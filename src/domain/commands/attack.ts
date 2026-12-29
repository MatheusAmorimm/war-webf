import type { BoardIndex, TerritoryId } from '@/domain/board/types';
import type { DomainEvent } from '@/domain/events/domain-event';
import type { GameState, PlayerState, TerritoryState } from '@/domain/model/entities';
import { violation, type RuleViolation } from '@/domain/model/errors';
import type { RngPort } from '@/domain/ports';
import {
  MAX_ATTACK_DICE,
  MAX_DEFENSE_DICE,
  computeOccupationBounds,
  resolveDiceRoll,
} from '@/domain/rules/combat';
import { getDestroyConversionReason } from '@/domain/rules/objectives';
import { getOwnedTerritories } from '@/domain/rules/reinforcement';
import { isAttackBlockedByRound } from '@/domain/rules/turn-flow';
import { err, ok } from '@/shared/result';
import { isValidPositiveInt, type Command, type CommandResult } from './command';

type AttackCommand = Extract<Command, { readonly type: 'Attack' }>;

function validateAttackPreconditions(
  state: GameState,
  from: TerritoryId,
  to: TerritoryId,
  boardIndex: BoardIndex
): RuleViolation | null {
  if (state.phase !== 'attack') {
    return violation('WRONG_PHASE', 'RN-10', 'Ataques só são permitidos na fase de ataque.');
  }
  if (isAttackBlockedByRound(state.round, state.rules)) {
    return violation('FIRST_ROUND_RESTRICTED', 'RN-11', 'Não é permitido atacar na primeira rodada.');
  }

  const player = state.players[state.currentPlayerIndex];
  const fromState = state.territories[from];
  const toState = state.territories[to];
  if (!player || !fromState || !toState) {
    return violation('INVALID_TERRITORY', 'RN-30');
  }
  if (fromState.ownerId !== player.id) {
    return violation('NOT_TERRITORY_OWNER', 'RN-30');
  }
  if (toState.ownerId === player.id) {
    return violation('TARGET_IS_OWN_TERRITORY', 'RN-30');
  }
  if (!boardIndex.isAdjacent(from, to)) {
    return violation('NOT_ADJACENT', 'RN-30');
  }
  if (fromState.armies < 2) {
    return violation('NOT_ENOUGH_ARMIES', 'RN-30', 'São necessários pelo menos 2 exércitos para atacar.');
  }
  return null;
}

function applyConquest(
  state: GameState,
  from: TerritoryId,
  to: TerritoryId,
  attackerArmies: number,
  lastDiceUsed: number,
  previousOwnerId: PlayerState['id'],
  rng: RngPort,
  boardIndex: BoardIndex
): { readonly state: GameState; readonly events: readonly DomainEvent[] } {
  const attacker = state.players[state.currentPlayerIndex] as PlayerState;
  const events: DomainEvent[] = [];

  const territories: Record<TerritoryId, TerritoryState> = {
    ...state.territories,
    [from]: { ...state.territories[from], armies: attackerArmies },
    [to]: { ownerId: attacker.id, armies: 0, fortifiedIn: 0 },
  };

  const bounds = computeOccupationBounds(attackerArmies, lastDiceUsed, state.rules);
  events.push({
    type: 'TerritoryConquered',
    playerId: attacker.id,
    previousOwnerId,
    from,
    to,
    minOccupation: bounds.min,
    maxOccupation: bounds.max,
  });

  // RN-55 & RN-28: Handle defender elimination and transfer at most 1 card to conqueror (rest discarded).
  let players = state.players;
  const remainingDefenderTerritories = getOwnedTerritories(previousOwnerId, territories, boardIndex);
  if (remainingDefenderTerritories.length === 0) {
    const defender = players.find((p) => p.id === previousOwnerId);
    if (defender && defender.alive) {
      let transferredCards: readonly PlayerState['hand'][number][] = [];
      let discardedFromElimination: readonly PlayerState['hand'][number][] = defender.hand;
      if (state.rules.conquerorTakesCards && defender.hand.length > 0) {
        const pickIdx = rng.nextInt(0, defender.hand.length - 1);
        const stolen = defender.hand[pickIdx] as PlayerState['hand'][number];
        transferredCards = [stolen];
        discardedFromElimination = defender.hand.filter((_, idx) => idx !== pickIdx);
      }

      players = players.map((p) => {
        if (p.id === defender.id) {
          return { ...p, alive: false, eliminatedBy: attacker.id, hand: [] };
        }
        if (p.id === attacker.id && transferredCards.length > 0) {
          return { ...p, hand: [...p.hand, ...transferredCards] };
        }
        return p;
      });

      events.push({
        type: 'PlayerEliminated',
        eliminatedPlayerId: defender.id,
        eliminatedColor: defender.color,
        byPlayerId: attacker.id,
        transferredCardCount: transferredCards.length,
      });

      // RN-52: Convert any other player's destroy objective targeting the newly eliminated color.
      const updatedPlayers = players;
      players = updatedPlayers.map((p) => {
        const obj = p.objective;
        if (!obj || p.id === attacker.id) {
          return p;
        }
        const reason = getDestroyConversionReason(obj, p, updatedPlayers);
        if (reason && obj.type === 'destroy') {
          events.push({
            type: 'ObjectiveConverted',
            playerId: p.id,
            objectiveId: obj.id,
            reason,
          });
          return { ...p, objective: { ...obj, convertedTo24: true } };
        }
        return p;
      });

      return {
        state: {
          ...state,
          players,
          territories,
          discard:
            discardedFromElimination.length > 0
              ? [...state.discard, ...discardedFromElimination]
              : state.discard,
          conqueredThisTurn: true,
          pendingOccupation: {
            from,
            to,
            min: bounds.min,
            max: bounds.max,
          },
        },
        events,
      };
    }
  }

  return {
    state: {
      ...state,
      players,
      territories,
      conqueredThisTurn: true,
      pendingOccupation: {
        from,
        to,
        min: bounds.min,
        max: bounds.max,
      },
    },
    events,
  };
}

export function handleAttack(
  state: GameState,
  command: AttackCommand,
  rng: RngPort,
  boardIndex: BoardIndex
): CommandResult {
  const preError = validateAttackPreconditions(state, command.from, command.to, boardIndex);
  if (preError) {
    return err(preError);
  }

  const fromState = state.territories[command.from];
  const toState = state.territories[command.to];
  const maxAttackerDice = Math.min(MAX_ATTACK_DICE, fromState.armies - 1);

  if (!isValidPositiveInt(command.diceCount) || command.diceCount > maxAttackerDice) {
    return err(
      violation(
        'INVALID_DICE_COUNT',
        'RN-31',
        `Quantidade de dados inválida (permitido: 1..${maxAttackerDice}).`
      )
    );
  }

  // RN-32: Defense rolls at most the same number of dice used by the attacker (1x1, 2x2, 3x3).
  const defenderDice = Math.min(MAX_DEFENSE_DICE, toState.armies, command.diceCount);
  const roll = resolveDiceRoll(command.diceCount, defenderDice, rng);
  const player = state.players[state.currentPlayerIndex] as PlayerState;

  const events: DomainEvent[] = [
    {
      type: 'AttackResolved',
      playerId: player.id,
      from: command.from,
      to: command.to,
      attackerRolls: roll.attackerRolls,
      defenderRolls: roll.defenderRolls,
      attackerLosses: roll.attackerLosses,
      defenderLosses: roll.defenderLosses,
      rollIndex: 0,
    },
  ];

  const nextAttackerArmies = fromState.armies - roll.attackerLosses;
  const nextDefenderArmies = toState.armies - roll.defenderLosses;

  if (nextDefenderArmies <= 0) {
    const conquest = applyConquest(
      state,
      command.from,
      command.to,
      nextAttackerArmies,
      command.diceCount,
      toState.ownerId,
      rng,
      boardIndex
    );
    return ok({ state: conquest.state, events: [...events, ...conquest.events] });
  }

  return ok({
    state: {
      ...state,
      territories: {
        ...state.territories,
        [command.from]: { ...fromState, armies: nextAttackerArmies },
        [command.to]: { ...toState, armies: nextDefenderArmies },
      },
    },
    events,
  });
}

