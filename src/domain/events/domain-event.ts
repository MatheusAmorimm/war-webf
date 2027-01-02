import type { ContinentId, TerritoryId } from '@/domain/board/types';
import type { CardId, ObjectiveId, PlayerId } from '@/domain/model/ids';
import type { Card, GamePhase, WinnerInfo } from '@/domain/model/entities';
import type { ArmyColor } from '@/domain/model/rules';

export type DomainEvent =
  | {
      readonly type: 'GameStarted';
      readonly playerOrder: readonly PlayerId[];
      readonly round: number;
    }
  | {
      readonly type: 'ArmiesPlaced';
      readonly playerId: PlayerId;
      readonly territoryId: TerritoryId;
      readonly amount: number;
      readonly fromFree: number;
      readonly fromContinent?: { readonly continentId: ContinentId; readonly amount: number };
    }
  | {
      readonly type: 'ArmiesPlacementUndone';
      readonly playerId: PlayerId;
      readonly territoryId: TerritoryId;
      readonly amount: number;
    }
  | {
      readonly type: 'CardsTraded';
      readonly playerId: PlayerId;
      readonly cardIds: readonly CardId[];
      readonly bonusArmies: number;
      readonly territoryBonuses: readonly TerritoryId[];
    }
  | {
      readonly type: 'AttackResolved';
      readonly playerId: PlayerId;
      readonly from: TerritoryId;
      readonly to: TerritoryId;
      readonly attackerRolls: readonly number[];
      readonly defenderRolls: readonly number[];
      readonly attackerLosses: number;
      readonly defenderLosses: number;
      readonly rollIndex: number;
    }
  | {
      readonly type: 'TerritoryConquered';
      readonly playerId: PlayerId;
      readonly previousOwnerId: PlayerId;
      readonly from: TerritoryId;
      readonly to: TerritoryId;
      readonly minOccupation: number;
      readonly maxOccupation: number;
    }
  | {
      readonly type: 'OccupationCompleted';
      readonly playerId: PlayerId;
      readonly from: TerritoryId;
      readonly to: TerritoryId;
      readonly amount: number;
    }
  | {
      readonly type: 'PlayerEliminated';
      readonly eliminatedPlayerId: PlayerId;
      readonly eliminatedColor: ArmyColor;
      readonly byPlayerId: PlayerId;
      readonly transferredCardCount: number;
    }
  | {
      readonly type: 'PlayerSurrendered';
      readonly playerId: PlayerId;
      readonly playerColor: ArmyColor;
      readonly discardedCardCount: number;
    }
  | {
      readonly type: 'ObjectiveConverted';
      readonly playerId: PlayerId;
      readonly objectiveId: ObjectiveId;
      readonly newObjectiveId?: ObjectiveId;
      readonly reason: 'colorAbsent' | 'selfTarget' | 'eliminatedByOther' | 'targetSurrendered';
    }
  | {
      readonly type: 'ArmiesFortified';
      readonly playerId: PlayerId;
      readonly from: TerritoryId;
      readonly to: TerritoryId;
      readonly amount: number;
    }
  | {
      readonly type: 'CardDrawn';
      readonly playerId: PlayerId;
      readonly card: Card;
    }
  | {
      readonly type: 'DeckReshuffled';
      readonly cardCount: number;
    }
  | {
      readonly type: 'PhaseChanged';
      readonly playerId: PlayerId;
      readonly from: GamePhase;
      readonly to: GamePhase;
    }
  | {
      readonly type: 'TurnStarted';
      readonly playerId: PlayerId;
      readonly round: number;
      readonly freeReinforcements: number;
      readonly continentReinforcements: Readonly<Partial<Record<ContinentId, number>>>;
    }
  | {
      readonly type: 'OperatorArmiesAdded';
      readonly territoryId: TerritoryId;
      readonly targetPlayerId: PlayerId;
      readonly amount: number;
    }
  | {
      readonly type: 'OperatorTurnSkipped';
      readonly skippedPlayerId: PlayerId;
    }
  | {
      readonly type: 'GameWon';
      readonly winner: WinnerInfo;
    };

