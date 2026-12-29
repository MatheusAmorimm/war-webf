import type { BoardIndex, TerritoryId } from '@/domain/board/types';
import type { DomainEvent } from '@/domain/events/domain-event';
import type { GameState, PlayerState, TerritoryState } from '@/domain/model/entities';
import { violation } from '@/domain/model/errors';
import type { RngPort } from '@/domain/ports';
import { MANDATORY_TRADE_HAND_SIZE, drawCard } from '@/domain/rules/cards';
import { calculateReinforcements, getTotalReinforcements } from '@/domain/rules/reinforcement';
import {
  findNextAlivePlayerIndex,
  isAttackBlockedByRound,
  isFortifyBlockedByRound,
} from '@/domain/rules/turn-flow';
import { assertNever } from '@/shared/assert';
import { err, ok } from '@/shared/result';
import type { CommandResult } from './command';

export function startNextTurn(
  state: GameState,
  events: DomainEvent[],
  boardIndex: BoardIndex
): CommandResult {
  // RN-42: Reset fortifiedIn markers on every territory before the next player's turn.
  const resetTerritories = {} as Record<TerritoryId, TerritoryState>;
  for (const territory of boardIndex.board.territories) {
    const tState = state.territories[territory.id];
    resetTerritories[territory.id] =
      tState.fortifiedIn === 0 ? tState : { ...tState, fortifiedIn: 0 };
  }

  const { nextIndex, wrappedRound } = findNextAlivePlayerIndex(
    state.players,
    state.currentPlayerIndex
  );
  const nextRound = wrappedRound ? state.round + 1 : state.round;
  const nextPlayer = state.players[nextIndex] as PlayerState;
  const reinforcements = calculateReinforcements(
    nextPlayer.id,
    resetTerritories,
    state.rules,
    boardIndex
  );

  const currentPlayer = state.players[state.currentPlayerIndex] as PlayerState;
  events.push({
    type: 'PhaseChanged',
    playerId: currentPlayer.id,
    from: state.phase,
    to: 'reinforce',
  });
  events.push({
    type: 'TurnStarted',
    playerId: nextPlayer.id,
    round: nextRound,
    freeReinforcements: reinforcements.free,
    continentReinforcements: reinforcements.byContinent,
  });

  return ok({
    state: {
      ...state,
      territories: resetTerritories,
      round: nextRound,
      currentPlayerIndex: nextIndex,
      phase: 'reinforce',
      reinforcements,
      reinforceHistory: [],
      conqueredThisTurn: false,
      pendingOccupation: null,
    },
    events,
  });
}

function awardConquestCardIfEarned(
  state: GameState,
  rng: RngPort,
  events: DomainEvent[]
): GameState {
  if (!state.conqueredThisTurn) {
    return state;
  }
  const currentPlayer = state.players[state.currentPlayerIndex] as PlayerState;
  const drawn = drawCard(state.deck, state.discard, rng);
  if (drawn.reshuffled) {
    events.push({
      type: 'DeckReshuffled',
      cardCount: drawn.deck.length,
    });
  }
  if (!drawn.card) {
    return { ...state, deck: drawn.deck, discard: drawn.discard };
  }

  events.push({
    type: 'CardDrawn',
    playerId: currentPlayer.id,
    card: drawn.card,
  });

  const nextCard = drawn.card;
  const nextPlayers = state.players.map((p, idx) =>
    idx === state.currentPlayerIndex ? { ...p, hand: [...p.hand, nextCard] } : p
  );

  return {
    ...state,
    players: nextPlayers,
    deck: drawn.deck,
    discard: drawn.discard,
  };
}

export function handleEndPhase(
  state: GameState,
  rng: RngPort,
  boardIndex: BoardIndex
): CommandResult {
  const player = state.players[state.currentPlayerIndex] as PlayerState;
  const events: DomainEvent[] = [];

  switch (state.phase) {
    case 'reinforce': {
      // RN-25: Must trade while holding 5+ cards.
      if (player.hand.length >= MANDATORY_TRADE_HAND_SIZE) {
        return err(violation('MUST_TRADE_CARDS', 'RN-25'));
      }
      // RN-15: All reinforcement pools must be exhausted before leaving reinforce phase.
      if (getTotalReinforcements(state.reinforcements) > 0) {
        return err(violation('REINFORCEMENTS_REMAINING', 'RN-15'));
      }

      // RN-11: Round 1 skips attack (and fortify if configured).
      if (isAttackBlockedByRound(state.round, state.rules)) {
        if (isFortifyBlockedByRound(state.round, state.rules)) {
          return startNextTurn(state, events, boardIndex);
        }
        events.push({
          type: 'PhaseChanged',
          playerId: player.id,
          from: 'reinforce',
          to: 'fortify',
        });
        return ok({
          state: { ...state, phase: 'fortify', reinforceHistory: [] },
          events,
        });
      }

      events.push({
        type: 'PhaseChanged',
        playerId: player.id,
        from: 'reinforce',
        to: 'attack',
      });
      return ok({
        state: { ...state, phase: 'attack', reinforceHistory: [] },
        events,
      });
    }

    case 'attack': {
      // RN-26: Award at most 1 card when leaving attack phase if a territory was conquered.
      const afterCard = awardConquestCardIfEarned(state, rng, events);
      if (isFortifyBlockedByRound(afterCard.round, afterCard.rules)) {
        return startNextTurn(afterCard, events, boardIndex);
      }
      events.push({
        type: 'PhaseChanged',
        playerId: player.id,
        from: 'attack',
        to: 'fortify',
      });
      return ok({
        state: { ...afterCard, phase: 'fortify' },
        events,
      });
    }

    case 'fortify': {
      // RN-42: Also safely award card if somehow not drawn yet, then pass turn.
      return startNextTurn(state, events, boardIndex);
    }

    case 'gameOver':
      return err(violation('GAME_OVER', 'RN-51'));

    default:
      return assertNever(state.phase);
  }
}

