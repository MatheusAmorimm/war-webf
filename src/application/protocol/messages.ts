import type { TerritoryId } from '@/domain/board/types';
import type { DomainEvent } from '@/domain/events/domain-event';
import type { Card, GamePhase, Objective, PendingOccupation, PlacementRecord, ReinforcementPool, TerritoryState, WinnerInfo } from '@/domain/model/entities';
import type { RuleViolationCode } from '@/domain/model/errors';
import type { CardId, PlayerId } from '@/domain/model/ids';
import type { ArmyColor, GameRules } from '@/domain/model/rules';
import type { BotDifficulty } from '@/application/bots/bot-strategy';

export const PROTOCOL_VERSION = 1 as const;
export const MAX_PLAYER_NAME_LENGTH = 16 as const;
export const MAX_CHAT_MESSAGE_LENGTH = 120 as const;
export const MAX_ROOM_CODE_LENGTH = 6 as const;

export type LobbyStage = 'gathering' | 'empireSelect';

export interface Envelope<T extends { readonly type: string }> {
  readonly v: typeof PROTOCOL_VERSION;
  readonly type: T['type'];
  readonly payload: T;
}

// SEC-01: Client intents intentionally omit actorId — authority resolves actor from the connection.
export type ClientCommandIntent =
  | {
      readonly type: 'PlaceArmies';
      readonly territoryId: TerritoryId;
      readonly amount: number;
    }
  | { readonly type: 'UndoPlaceArmies' }
  | {
      readonly type: 'TradeCards';
      readonly cardIds: readonly CardId[];
    }
  | {
      readonly type: 'Attack';
      readonly from: TerritoryId;
      readonly to: TerritoryId;
      readonly diceCount: number;
    }
  | {
      readonly type: 'Occupy';
      readonly amount: number;
    }
  | {
      readonly type: 'Fortify';
      readonly from: TerritoryId;
      readonly to: TerritoryId;
      readonly amount: number;
    }
  | { readonly type: 'EndPhase' }
  | { readonly type: 'Surrender' };

export interface LobbySeatView {
  readonly id: PlayerId;
  readonly name: string;
  readonly color: ArmyColor;
  readonly kind: 'human' | 'bot';
  readonly botDifficulty?: BotDifficulty;
  readonly ready: boolean;
  readonly connected: boolean;
  readonly isHost: boolean;
}

export interface LobbyState {
  readonly roomCode: string;
  readonly rules: GameRules;
  readonly seats: readonly LobbySeatView[];
  readonly stage: LobbyStage;
  readonly started: boolean;
}

export interface PresenceEntry {
  readonly seatId: PlayerId;
  readonly connected: boolean;
  readonly lastSeen: number;
}

export interface ChatMessage {
  readonly id: string;
  readonly fromId: PlayerId;
  readonly fromName: string;
  readonly color: ArmyColor;
  readonly text: string;
  readonly at: number;
}

// RN-80..RN-82: Secret-filtered player projection sent by the authority.
export interface PlayerPublicView {
  readonly id: PlayerId;
  readonly name: string;
  readonly color: ArmyColor;
  readonly kind: 'human' | 'bot';
  readonly alive: boolean;
  readonly surrendered: boolean;
  readonly eliminatedBy: PlayerId | null;
  readonly handCount: number;
  readonly hand: readonly Card[] | null;
  readonly objective: Objective | null;
}

export interface PlayerView {
  readonly version: number;
  readonly rules: GameRules;
  readonly boardId: 'classic-42';
  readonly players: readonly PlayerPublicView[];
  readonly territories: Readonly<Record<TerritoryId, TerritoryState>>;
  readonly deckCount: number;
  readonly discardCount: number;
  readonly tradeCount: number;
  readonly round: number;
  readonly currentPlayerIndex: number;
  readonly phase: GamePhase;
  readonly reinforcements: ReinforcementPool;
  readonly reinforceHistory: readonly PlacementRecord[];
  readonly conqueredThisTurn: boolean;
  readonly pendingOccupation: PendingOccupation | null;
  readonly winner: WinnerInfo | null;
  // RN-71: Optional authority-computed epoch ms deadline for the active human turn.
  readonly turnDeadlineAt: number | null;
  // RN-71: Authoritative relative ms remaining at send time (immune to client clock skew).
  readonly turnRemainingMs: number | null;
}

export type VisibleEvent =
  | Exclude<DomainEvent, { readonly type: 'CardDrawn' } | { readonly type: 'ObjectiveConverted' }>
  | { readonly type: 'CardDrawn'; readonly playerId: PlayerId; readonly card: Card }
  | { readonly type: 'CardDrawnHidden'; readonly playerId: PlayerId; readonly count: 1 }
  | Extract<DomainEvent, { readonly type: 'ObjectiveConverted' }>;

export type ClientMessage =
  | {
      readonly type: 'hello';
      readonly roomCode: string;
      readonly sessionToken: string;
      readonly name: string;
      readonly preferredColor: ArmyColor;
      readonly spectate?: boolean;
    }
  | { readonly type: 'lobby.setReady'; readonly ready: boolean }
  | { readonly type: 'lobby.updateName'; readonly name: string }
  | { readonly type: 'lobby.selectColor'; readonly color: ArmyColor }
  | { readonly type: 'lobby.openEmpireSelect' }
  | { readonly type: 'lobby.backToGathering' }
  | { readonly type: 'lobby.updateRules'; readonly rules: Partial<GameRules> }
  | { readonly type: 'lobby.addBot'; readonly difficulty?: BotDifficulty }
  | { readonly type: 'lobby.removeBot'; readonly botId: PlayerId }
  | { readonly type: 'lobby.start' }
  | {
      readonly type: 'command';
      readonly seq: number;
      readonly command: ClientCommandIntent;
    }
  | { readonly type: 'chat'; readonly text: string }
  | { readonly type: 'sync.request'; readonly sinceVersion: number }
  | { readonly type: 'ping'; readonly t: number };

export type ServerMessage =
  | {
      readonly type: 'welcome';
      readonly seatId: PlayerId | null;
      readonly lobby: LobbyState | null;
      readonly snapshot: PlayerView | null;
    }
  | { readonly type: 'lobby.state'; readonly lobby: LobbyState }
  | { readonly type: 'game.snapshot'; readonly version: number; readonly view: PlayerView }
  | {
      readonly type: 'game.events';
      readonly fromVersion: number;
      readonly toVersion: number;
      readonly events: readonly VisibleEvent[];
      readonly view: PlayerView;
    }
  | {
      readonly type: 'command.rejected';
      readonly seq: number;
      readonly code: RuleViolationCode;
      readonly rule: string;
    }
  | { readonly type: 'chat.message'; readonly message: ChatMessage }
  | { readonly type: 'presence'; readonly seats: readonly PresenceEntry[] }
  | { readonly type: 'pong'; readonly t: number; readonly turnRemainingMs?: number | null }
  | { readonly type: 'error'; readonly code: string; readonly message: string };

