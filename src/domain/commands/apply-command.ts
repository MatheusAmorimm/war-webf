import { CLASSIC_BOARD_INDEX } from '@/domain/board/classic-board';
import type { BoardIndex } from '@/domain/board/types';
import type { GameState } from '@/domain/model/entities';
import { violation } from '@/domain/model/errors';
import type { RngPort } from '@/domain/ports';
import { evaluatePlayerVictory } from '@/domain/rules/objectives';
import { assertNever } from '@/shared/assert';
import { err, ok } from '@/shared/result';
import { handleAttack } from './attack';
import type { Command, CommandResult } from './command';
import { handleEndPhase } from './end-phase';
import { handleFortify } from './fortify';
import { handleOccupy } from './occupy';
import { handlePlaceArmies, handleUndoPlaceArmies } from './place-armies';
import { handleSurrender } from './surrender';
import { handleTradeCards } from './trade-cards';

function dispatchCommand(
  state: GameState,
  command: Command,
  rng: RngPort,
  boardIndex: BoardIndex
): CommandResult {
  switch (command.type) {
    case 'PlaceArmies':
      return handlePlaceArmies(state, command, boardIndex);
    case 'UndoPlaceArmies':
      return handleUndoPlaceArmies(state);
    case 'TradeCards':
      return handleTradeCards(state, command);
    case 'Attack':
      return handleAttack(state, command, rng, boardIndex);
    case 'Occupy':
      return handleOccupy(state, command);
    case 'Fortify':
      return handleFortify(state, command, boardIndex);
    case 'EndPhase':
      return handleEndPhase(state, rng, boardIndex);
    case 'Surrender':
      return handleSurrender(state, command, rng, boardIndex);
    default:
      return assertNever(command);
  }
}

export function applyCommand(
  state: GameState,
  command: Command,
  rng: RngPort,
  boardIndex: BoardIndex = CLASSIC_BOARD_INDEX
): CommandResult {
  if (state.phase === 'gameOver' || state.winner !== null) {
    return err(violation('GAME_OVER', 'RN-51', 'A partida já foi encerrada.'));
  }

  const activePlayer = state.players[state.currentPlayerIndex];
  if (command.type !== 'Surrender') {
    if (!activePlayer || activePlayer.id !== command.actorId) {
      return err(violation('NOT_YOUR_TURN', 'RN-10', 'Não é a vez deste jogador.'));
    }

    // RN-34: While occupation is pending, only Occupy commands are accepted.
    if (state.pendingOccupation !== null && command.type !== 'Occupy') {
      return err(
        violation('OCCUPATION_PENDING', 'RN-34', 'Confirme a ocupação do território conquistado.')
      );
    }
  }

  const result = dispatchCommand(state, command, rng, boardIndex);
  if (!result.ok) {
    return result;
  }

  const versionedState: GameState = {
    ...result.value.state,
    version: state.version + 1,
  };

  // RN-51 / RN-55 / RN-57: Evaluate victory after every accepted command.
  const winner =
    command.type === 'Surrender'
      ? (() => {
          const alivePlayers = versionedState.players.filter((p) => p.alive);
          return alivePlayers.length === 1 && alivePlayers[0]
            ? ({ playerId: alivePlayers[0].id, reason: 'lastStanding' } as const)
            : null;
        })()
      : activePlayer
        ? evaluatePlayerVictory(versionedState, activePlayer.id, boardIndex)
        : null;
  if (winner) {
    return ok({
      state: {
        ...versionedState,
        phase: 'gameOver',
        pendingOccupation: null,
        winner,
      },
      events: [
        ...result.value.events,
        {
          type: 'GameWon',
          winner,
        },
      ],
    });
  }

  return ok({
    state: versionedState,
    events: result.value.events,
  });
}
