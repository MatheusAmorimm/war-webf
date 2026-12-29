import type { BoardIndex } from '@/domain/board/types';
import type { DomainEvent } from '@/domain/events/domain-event';
import type { GameState, PlayerState } from '@/domain/model/entities';
import { violation } from '@/domain/model/errors';
import type { RngPort } from '@/domain/ports';
import { reassignInvalidDestroyObjectives } from '@/domain/rules/objectives';
import { err, ok } from '@/shared/result';
import type { Command, CommandResult } from './command';
import { startNextTurn } from './end-phase';

type SurrenderCommand = Extract<Command, { readonly type: 'Surrender' }>;

// RN-57: Immediate surrender leaving the player's territories as passive garrisons.
export function handleSurrender(
  state: GameState,
  command: SurrenderCommand,
  rng: RngPort,
  boardIndex: BoardIndex
): CommandResult {
  const actorIndex = state.players.findIndex((p) => p.id === command.actorId);
  const actor = state.players[actorIndex];
  if (!actor || !actor.alive) {
    return err(
      violation(
        'PLAYER_ALREADY_ELIMINATED',
        'RN-57',
        'Este jogador já foi eliminado ou se rendeu.'
      )
    );
  }

  const events: DomainEvent[] = [
    {
      type: 'PlayerSurrendered',
      playerId: actor.id,
      playerColor: actor.color,
      discardedCardCount: actor.hand.length,
    },
  ];

  const discard = actor.hand.length > 0 ? [...state.discard, ...actor.hand] : state.discard;
  const playersAfterSurrender: PlayerState[] = state.players.map((p, idx) =>
    idx === actorIndex ? { ...p, alive: false, surrendered: true, eliminatedBy: null, hand: [] } : p
  );

  // RN-52: Reassign destroy objectives targeting the surrendered player to unused objectives.
  const reassigned = reassignInvalidDestroyObjectives(playersAfterSurrender, null, rng);
  const players = reassigned.players;
  events.push(...reassigned.events);

  const alivePlayers = players.filter((p) => p.alive);
  const wasActivePlayer = actorIndex === state.currentPlayerIndex;

  let territories = state.territories;
  let pendingOccupation = state.pendingOccupation;

  // RN-06: Auto-complete pending occupation with min armies if active player surrendered or match ends.
  if (pendingOccupation !== null && (wasActivePlayer || alivePlayers.length <= 1)) {
    const pending = pendingOccupation;
    const fromState = territories[pending.from];
    const toState = territories[pending.to];
    const lockedArmies = state.rules.occupiedArmiesCanFortify ? 0 : pending.min;
    territories = {
      ...territories,
      [pending.from]: {
        ...fromState,
        armies: fromState.armies - pending.min,
      },
      [pending.to]: {
        ...toState,
        armies: pending.min,
        fortifiedIn: lockedArmies,
      },
    };
    const activeBefore = state.players[state.currentPlayerIndex];
    events.push({
      type: 'OccupationCompleted',
      playerId: activeBefore?.id ?? fromState.ownerId,
      from: pending.from,
      to: pending.to,
      amount: pending.min,
    });
    pendingOccupation = null;
  }

  const nextState: GameState = {
    ...state,
    players,
    territories,
    discard,
    pendingOccupation,
  };

  if (alivePlayers.length <= 1) {
    return ok({ state: nextState, events });
  }

  if (wasActivePlayer) {
    return startNextTurn(nextState, events, boardIndex);
  }

  return ok({ state: nextState, events });
}

