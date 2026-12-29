import type { CardShape, ContinentId, TerritoryId } from '@/domain/board/types';
import type { CardId, ObjectiveId, PlayerId } from './ids';
import type { ArmyColor, GameRules } from './rules';

export type TerritoryCard = {
  readonly id: CardId;
  readonly kind: 'territory';
  readonly territoryId: TerritoryId;
  readonly shape: CardShape;
};

export type Wildcard = {
  readonly id: CardId;
  readonly kind: 'wild';
};

export type Card = TerritoryCard | Wildcard;

export type Objective =
  | {
      readonly id: ObjectiveId;
      readonly type: 'continents';
      readonly continents: readonly ContinentId[];
    }
  | {
      readonly id: ObjectiveId;
      readonly type: 'continentsPlusOne';
      readonly continents: readonly ContinentId[];
    }
  | {
      readonly id: ObjectiveId;
      readonly type: 'territories';
      readonly count: number;
      readonly minArmiesPerTerritory: number;
    }
  | {
      readonly id: ObjectiveId;
      readonly type: 'destroy';
      readonly targetColor: ArmyColor;
      readonly convertedTo24: boolean;
    }
  | {
      readonly id: ObjectiveId;
      readonly type: 'domination';
    };

export interface TerritoryState {
  readonly ownerId: PlayerId;
  readonly armies: number;
  // RN-41: armies that cannot leave this territory during the current fortify phase.
  readonly fortifiedIn: number;
}

export interface PlayerState {
  readonly id: PlayerId;
  readonly name: string;
  readonly color: ArmyColor;
  readonly kind: 'human' | 'bot';
  readonly alive: boolean;
  readonly surrendered: boolean;
  readonly eliminatedBy: PlayerId | null;
  readonly hand: readonly Card[];
  readonly objective: Objective | null;
}

// RN-15: Separate reinforcement pools for free vs. continent-restricted armies.
export interface ReinforcementPool {
  readonly free: number;
  readonly byContinent: Readonly<Partial<Record<ContinentId, number>>>;
}

export interface PlacementRecord {
  readonly territoryId: TerritoryId;
  readonly fromFree: number;
  readonly fromContinent?: {
    readonly continentId: ContinentId;
    readonly amount: number;
  };
}

// RN-34: Pending mandatory occupation after conquering a territory.
export interface PendingOccupation {
  readonly from: TerritoryId;
  readonly to: TerritoryId;
  readonly min: number;
  readonly max: number;
}

export type GamePhase = 'reinforce' | 'attack' | 'fortify' | 'gameOver';

export interface WinnerInfo {
  readonly playerId: PlayerId;
  readonly reason: ObjectiveId | 'lastStanding' | 'domination';
}

export interface GameState {
  readonly version: number;
  readonly rules: GameRules;
  readonly boardId: 'classic-42';
  readonly players: readonly PlayerState[];
  readonly territories: Readonly<Record<TerritoryId, TerritoryState>>;
  readonly deck: readonly Card[];
  readonly discard: readonly Card[];
  readonly tradeCount: number;
  readonly round: number;
  readonly currentPlayerIndex: number;
  readonly phase: GamePhase;
  readonly reinforcements: ReinforcementPool;
  readonly reinforceHistory: readonly PlacementRecord[];
  readonly conqueredThisTurn: boolean;
  readonly pendingOccupation: PendingOccupation | null;
  readonly winner: WinnerInfo | null;
}

