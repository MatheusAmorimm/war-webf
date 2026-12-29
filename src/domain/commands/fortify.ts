import type { BoardIndex } from '@/domain/board/types';
import type { GameState } from '@/domain/model/entities';
import { violation } from '@/domain/model/errors';
import { canFortifyRoute, getMovableArmies } from '@/domain/rules/fortify';
import { isFortifyBlockedByRound } from '@/domain/rules/turn-flow';
import { err, ok } from '@/shared/result';
import { isValidPositiveInt, type Command, type CommandResult } from './command';

type FortifyCommand = Extract<Command, { readonly type: 'Fortify' }>;

// RN-40, RN-41: Fortify armies along connected path or direct adjacency per GameRules.
export function handleFortify(
  state: GameState,
  command: FortifyCommand,
  boardIndex: BoardIndex
): CommandResult {
  if (state.phase !== 'fortify') {
    return err(violation('WRONG_PHASE', 'RN-40', 'Remanejamento só é permitido na fase de remanejamento.'));
  }
  if (isFortifyBlockedByRound(state.round, state.rules)) {
    return err(violation('FIRST_ROUND_RESTRICTED', 'RN-11', 'Não é permitido remanejar na primeira rodada.'));
  }
  if (!isValidPositiveInt(command.amount)) {
    return err(violation('INVALID_AMOUNT', 'RN-40', 'Quantidade deve ser um inteiro positivo.'));
  }

  const player = state.players[state.currentPlayerIndex];
  const fromState = state.territories[command.from];
  const toState = state.territories[command.to];
  if (!player || !fromState || !toState) {
    return err(violation('INVALID_TERRITORY', 'RN-40'));
  }
  if (fromState.ownerId !== player.id || toState.ownerId !== player.id) {
    return err(violation('NOT_TERRITORY_OWNER', 'RN-40'));
  }

  if (!canFortifyRoute(command.from, command.to, player.id, state.territories, state.rules, boardIndex)) {
    const code = state.rules.fortifyMode === 'adjacentOnce' ? 'NOT_ADJACENT' : 'NO_CONNECTED_PATH';
    return err(violation(code, 'RN-40'));
  }

  const movable = getMovableArmies(fromState);
  if (command.amount > movable) {
    return err(
      violation(
        'NOT_ENOUGH_ARMIES',
        'RN-41',
        `Máximo de exércitos disponíveis para remanejar: ${movable}.`
      )
    );
  }

  return ok({
    state: {
      ...state,
      territories: {
        ...state.territories,
        [command.from]: {
          ...fromState,
          armies: fromState.armies - command.amount,
        },
        [command.to]: {
          ...toState,
          armies: toState.armies + command.amount,
          fortifiedIn: toState.fortifiedIn + command.amount,
        },
      },
    },
    events: [
      {
        type: 'ArmiesFortified',
        playerId: player.id,
        from: command.from,
        to: command.to,
        amount: command.amount,
      },
    ],
  });
}

