import type { GameState } from '@/domain/model/entities';
import { violation } from '@/domain/model/errors';
import { err, ok } from '@/shared/result';
import { isValidPositiveInt, type Command, type CommandResult } from './command';

type OccupyCommand = Extract<Command, { readonly type: 'Occupy' }>;

// RN-34: Mandatory occupation after conquering a territory.
export function handleOccupy(state: GameState, command: OccupyCommand): CommandResult {
  const pending = state.pendingOccupation;
  if (!pending) {
    return err(violation('NO_OCCUPATION_PENDING', 'RN-34'));
  }

  if (!isValidPositiveInt(command.amount) || command.amount < pending.min || command.amount > pending.max) {
    return err(
      violation(
        'INVALID_AMOUNT',
        'RN-34',
        `Ocupação permitida entre ${pending.min} e ${pending.max} exército(s).`
      )
    );
  }

  const player = state.players[state.currentPlayerIndex];
  const fromState = state.territories[pending.from];
  const toState = state.territories[pending.to];

  // RN-41: If occupiedArmiesCanFortify is false, armies moved on occupation cannot be fortified later.
  const lockedArmies = state.rules.occupiedArmiesCanFortify ? 0 : command.amount;

  return ok({
    state: {
      ...state,
      territories: {
        ...state.territories,
        [pending.from]: {
          ...fromState,
          armies: fromState.armies - command.amount,
        },
        [pending.to]: {
          ...toState,
          armies: command.amount,
          fortifiedIn: lockedArmies,
        },
      },
      pendingOccupation: null,
    },
    events: [
      {
        type: 'OccupationCompleted',
        playerId: player?.id ?? fromState.ownerId,
        from: pending.from,
        to: pending.to,
        amount: command.amount,
      },
    ],
  });
}

