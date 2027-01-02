import { CLASSIC_BOARD_INDEX } from '@/domain/board/classic-board';
import type { BoardIndex, TerritoryId } from '@/domain/board/types';
import type { DomainEvent } from '@/domain/events/domain-event';
import type { GameState, PlayerState } from '@/domain/model/entities';
import { violation } from '@/domain/model/errors';
import { evaluatePlayerVictory } from '@/domain/rules/objectives';
import { assertNever } from '@/shared/assert';
import { err, ok } from '@/shared/result';
import { isValidPositiveInt, type CommandResult } from './command';
import { startNextTurn } from './end-phase';

export const MAX_OPERATOR_ADD_ARMIES = 500;

export type OperatorCommand =
  | {
      readonly type: 'AddArmies';
      readonly territoryId: TerritoryId;
      readonly amount: number;
    }
  | {
      readonly type: 'SkipTurn';
    };

// Executes owner-only moderation commands without bypassing RN-06 board invariants.
export function applyOperatorCommand(
  state: GameState,
  command: OperatorCommand,
  boardIndex: BoardIndex = CLASSIC_BOARD_INDEX
): CommandResult {
  if (state.phase === 'gameOver' || state.winner !== null) {
    return err(violation('GAME_OVER', 'RN-51', 'A partida já foi encerrada.'));
  }

  switch (command.type) {
    case 'AddArmies': {
      if (!isValidPositiveInt(command.amount) || command.amount > MAX_OPERATOR_ADD_ARMIES) {
        return err(
          violation(
            'INVALID_AMOUNT',
            'ADM',
            `Quantidade permitida entre 1 e ${MAX_OPERATOR_ADD_ARMIES} tropas.`
          )
        );
      }

      const target = state.territories[command.territoryId];
      const nextState: GameState = {
        ...state,
        territories: {
          ...state.territories,
          [command.territoryId]: {
            ...target,
            armies: target.armies + command.amount,
          },
        },
        version: state.version + 1,
      };
      const events: DomainEvent[] = [
        {
          type: 'OperatorArmiesAdded',
          territoryId: command.territoryId,
          targetPlayerId: target.ownerId,
          amount: command.amount,
        },
      ];

      const activePlayer = nextState.players[nextState.currentPlayerIndex];
      const winner = activePlayer
        ? evaluatePlayerVictory(nextState, activePlayer.id, boardIndex)
        : null;
      if (winner) {
        return ok({
          state: {
            ...nextState,
            phase: 'gameOver',
            pendingOccupation: null,
            winner,
          },
          events: [...events, { type: 'GameWon', winner }],
        });
      }

      return ok({ state: nextState, events });
    }

    case 'SkipTurn': {
      const currentPlayer = state.players[state.currentPlayerIndex] as PlayerState;
      const events: DomainEvent[] = [];
      let workingState: GameState = state;

      // Preserve armies >= 1 invariant if skipping while a conquered territory awaits occupation.
      if (workingState.pendingOccupation !== null) {
        const pending = workingState.pendingOccupation;
        const fromState = workingState.territories[pending.from];
        const toState = workingState.territories[pending.to];
        const moveAmount = Math.max(1, pending.min);
        workingState = {
          ...workingState,
          territories: {
            ...workingState.territories,
            [pending.from]: {
              ...fromState,
              armies: Math.max(1, fromState.armies - moveAmount),
            },
            [pending.to]: {
              ...toState,
              armies: moveAmount,
              fortifiedIn: 0,
            },
          },
          pendingOccupation: null,
        };
        events.push({
          type: 'OccupationCompleted',
          playerId: currentPlayer.id,
          from: pending.from,
          to: pending.to,
          amount: moveAmount,
        });
      }

      events.push({
        type: 'OperatorTurnSkipped',
        skippedPlayerId: currentPlayer.id,
      });

      const turned = startNextTurn(workingState, events, boardIndex);
      if (!turned.ok) {
        return turned;
      }

      return ok({
        state: {
          ...turned.value.state,
          version: state.version + 1,
        },
        events: turned.value.events,
      });
    }

    default:
      return assertNever(command);
  }
}

