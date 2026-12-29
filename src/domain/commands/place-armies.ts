import type { BoardIndex } from '@/domain/board/types';
import type { DomainEvent } from '@/domain/events/domain-event';
import type { GameState } from '@/domain/model/entities';
import { violation } from '@/domain/model/errors';
import { MANDATORY_TRADE_HAND_SIZE } from '@/domain/rules/cards';
import {
  consumeReinforcements,
  getAvailableForTerritory,
  getTotalContinentReinforcements,
  restoreReinforcements,
} from '@/domain/rules/reinforcement';
import { err, ok } from '@/shared/result';
import { isValidPositiveInt, type Command, type CommandResult } from './command';

type PlaceArmiesCommand = Extract<Command, { readonly type: 'PlaceArmies' }>;

export function handlePlaceArmies(
  state: GameState,
  command: PlaceArmiesCommand,
  boardIndex: BoardIndex
): CommandResult {
  if (state.phase !== 'reinforce') {
    return err(violation('WRONG_PHASE', 'RN-10', 'Reforços só podem ser posicionados na fase de reforço.'));
  }

  const player = state.players[state.currentPlayerIndex];
  if (!player) {
    return err(violation('NOT_YOUR_TURN', 'RN-10'));
  }

  // RN-25: Mandatory trade before placing armies when holding 5+ cards.
  if (player.hand.length >= MANDATORY_TRADE_HAND_SIZE) {
    return err(violation('MUST_TRADE_CARDS', 'RN-25', 'Você tem 5 ou mais cartas e deve trocar antes.'));
  }

  // SEC-03: Strict positive integer validation.
  if (!isValidPositiveInt(command.amount)) {
    return err(violation('INVALID_AMOUNT', 'RN-16', 'Quantidade deve ser um inteiro positivo.'));
  }

  const territoryDef = boardIndex.territoriesById[command.territoryId];
  const territoryState = state.territories[command.territoryId];
  if (!territoryDef || !territoryState) {
    return err(violation('INVALID_TERRITORY', 'RN-16'));
  }

  if (territoryState.ownerId !== player.id) {
    return err(violation('NOT_TERRITORY_OWNER', 'RN-13'));
  }

  const pendingContinentTotal = getTotalContinentReinforcements(state.reinforcements);
  const available = getAvailableForTerritory(state.reinforcements, territoryDef.continent);
  if (pendingContinentTotal > 0 && (state.reinforcements.byContinent[territoryDef.continent] ?? 0) === 0) {
    return err(
      violation(
        'NOT_ENOUGH_REINFORCEMENTS',
        'RN-14',
        'Posicione primeiro os bônus de continente antes das tropas livres.'
      )
    );
  }
  if (command.amount > available) {
    return err(
      violation(
        'NOT_ENOUGH_REINFORCEMENTS',
        'RN-15',
        `Disponível para este território: ${available}.`
      )
    );
  }

  const { nextPool, record } = consumeReinforcements(
    state.reinforcements,
    command.territoryId,
    territoryDef.continent,
    command.amount
  );

  const event: DomainEvent = record.fromContinent
    ? {
        type: 'ArmiesPlaced',
        playerId: player.id,
        territoryId: command.territoryId,
        amount: command.amount,
        fromFree: record.fromFree,
        fromContinent: record.fromContinent,
      }
    : {
        type: 'ArmiesPlaced',
        playerId: player.id,
        territoryId: command.territoryId,
        amount: command.amount,
        fromFree: record.fromFree,
      };

  return ok({
    state: {
      ...state,
      territories: {
        ...state.territories,
        [command.territoryId]: {
          ...territoryState,
          armies: territoryState.armies + command.amount,
        },
      },
      reinforcements: nextPool,
      reinforceHistory: [...state.reinforceHistory, record],
    },
    events: [event],
  });
}

// RN-16: Optional undo of last reinforcement placement before leaving reinforce phase.
export function handleUndoPlaceArmies(state: GameState): CommandResult {
  if (state.phase !== 'reinforce') {
    return err(violation('WRONG_PHASE', 'RN-16'));
  }
  if (!state.rules.allowReinforceUndo) {
    return err(violation('UNDO_DISABLED', 'RN-16'));
  }
  const lastRecord = state.reinforceHistory[state.reinforceHistory.length - 1];
  if (!lastRecord) {
    return err(violation('NOTHING_TO_UNDO', 'RN-16'));
  }

  const player = state.players[state.currentPlayerIndex];
  const territoryState = state.territories[lastRecord.territoryId];
  const amount = lastRecord.fromFree + (lastRecord.fromContinent?.amount ?? 0);

  return ok({
    state: {
      ...state,
      territories: {
        ...state.territories,
        [lastRecord.territoryId]: {
          ...territoryState,
          armies: territoryState.armies - amount,
        },
      },
      reinforcements: restoreReinforcements(state.reinforcements, lastRecord),
      reinforceHistory: state.reinforceHistory.slice(0, -1),
    },
    events: [
      {
        type: 'ArmiesPlacementUndone',
        playerId: player?.id ?? territoryState.ownerId,
        territoryId: lastRecord.territoryId,
        amount,
      },
    ],
  });
}
