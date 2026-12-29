import type { TerritoryId } from '@/domain/board/types';
import type { DomainEvent } from '@/domain/events/domain-event';
import type { GameState } from '@/domain/model/entities';
import type { RuleViolation } from '@/domain/model/errors';
import type { CardId, PlayerId } from '@/domain/model/ids';
import type { Result } from '@/shared/result';

export type Command =
  | {
      readonly type: 'PlaceArmies';
      readonly actorId: PlayerId;
      readonly territoryId: TerritoryId;
      readonly amount: number;
    }
  | {
      readonly type: 'UndoPlaceArmies';
      readonly actorId: PlayerId;
    }
  | {
      readonly type: 'TradeCards';
      readonly actorId: PlayerId;
      readonly cardIds: readonly CardId[];
    }
  | {
      readonly type: 'Attack';
      readonly actorId: PlayerId;
      readonly from: TerritoryId;
      readonly to: TerritoryId;
      readonly diceCount: number;
    }
  | {
      readonly type: 'Occupy';
      readonly actorId: PlayerId;
      readonly amount: number;
    }
  | {
      readonly type: 'Fortify';
      readonly actorId: PlayerId;
      readonly from: TerritoryId;
      readonly to: TerritoryId;
      readonly amount: number;
    }
  | {
      readonly type: 'EndPhase';
      readonly actorId: PlayerId;
    }
  | {
      readonly type: 'Surrender';
      readonly actorId: PlayerId;
    };

export interface CommandOutput {
  readonly state: GameState;
  readonly events: readonly DomainEvent[];
}

export type CommandResult = Result<CommandOutput, RuleViolation>;

export function isValidPositiveInt(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 1;
}

