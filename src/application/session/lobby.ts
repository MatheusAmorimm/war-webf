import { asPlayerId, type PlayerId } from '@/domain/model/ids';
import {
  ARMY_COLORS,
  DEFAULT_GAME_RULES,
  EMPIRE_BY_COLOR,
  type ArmyColor,
  type GameRules,
} from '@/domain/model/rules';
import type { BotDifficulty } from '@/application/bots/bot-strategy';
import type { LobbySeatView, LobbyStage, LobbyState } from '@/application/protocol/messages';

const MAX_SEATS = 6;

export interface SeatRecord {
  readonly id: PlayerId;
  readonly sessionToken: string | null; // Private to authority; bots have null.
  readonly name: string;
  readonly color: ArmyColor;
  readonly kind: 'human' | 'bot';
  readonly botDifficulty?: BotDifficulty;
  readonly ready: boolean;
  readonly connected: boolean;
  readonly isHost: boolean;
  readonly lastSeen: number;
}

export interface LobbyManagerState {
  readonly roomCode: string;
  readonly rules: GameRules;
  readonly seats: readonly SeatRecord[];
  readonly stage: LobbyStage;
  readonly started: boolean;
}

export function createLobbyState(roomCode: string, initialRules?: Partial<GameRules>): LobbyManagerState {
  return {
    roomCode,
    rules: Object.freeze({ ...DEFAULT_GAME_RULES, ...initialRules }),
    seats: [],
    stage: 'gathering',
    started: false,
  };
}

export function pickAvailableColor(seats: readonly SeatRecord[], preferred: ArmyColor): ArmyColor {
  const used = new Set(seats.map((s) => s.color));
  if (!used.has(preferred)) return preferred;
  return ARMY_COLORS.find((c) => !used.has(c)) ?? preferred;
}

export function toPublicLobbyState(lobby: LobbyManagerState): LobbyState {
  const seats: LobbySeatView[] = lobby.seats.map((seat) => {
    const base: LobbySeatView = {
      id: seat.id,
      name: seat.name,
      color: seat.color,
      kind: seat.kind,
      ready: seat.ready,
      connected: seat.connected,
      isHost: seat.isHost,
    };
    return seat.botDifficulty === undefined ? base : { ...base, botDifficulty: seat.botDifficulty };
  });

  return {
    roomCode: lobby.roomCode,
    rules: lobby.rules,
    seats,
    stage: lobby.stage,
    started: lobby.started,
  };
}

export function addHumanSeat(
  lobby: LobbyManagerState,
  params: {
    readonly sessionToken: string;
    readonly name: string;
    readonly preferredColor: ArmyColor;
    readonly now: number;
    readonly makeId: () => string;
  }
): { readonly lobby: LobbyManagerState; readonly seat: SeatRecord } | null {
  if (lobby.seats.length >= MAX_SEATS) return null;
  const color = pickAvailableColor(lobby.seats, params.preferredColor);
  const isHost = !lobby.seats.some((s) => s.isHost);
  const seat: SeatRecord = {
    id: asPlayerId(params.makeId()),
    sessionToken: params.sessionToken,
    name: params.name,
    color,
    kind: 'human',
    ready: false,
    connected: true,
    isHost,
    lastSeen: params.now,
  };
  return {
    lobby: { ...lobby, seats: [...lobby.seats, seat] },
    seat,
  };
}

export function addBotSeat(
  lobby: LobbyManagerState,
  difficulty: BotDifficulty,
  now: number,
  makeId: () => string
): { readonly lobby: LobbyManagerState; readonly seat: SeatRecord } | null {
  if (lobby.seats.length >= MAX_SEATS) return null;
  const color = pickAvailableColor(lobby.seats, ARMY_COLORS[0]);
  const seat: SeatRecord = {
    id: asPlayerId(makeId()),
    sessionToken: null,
    name: `Bot ${EMPIRE_BY_COLOR[color].emperor}`,
    color,
    kind: 'bot',
    botDifficulty: difficulty,
    ready: true,
    connected: true,
    isHost: false,
    lastSeen: now,
  };
  return {
    lobby: { ...lobby, seats: [...lobby.seats, seat] },
    seat,
  };
}

export function removeBotSeat(lobby: LobbyManagerState, botId: PlayerId): LobbyManagerState {
  return {
    ...lobby,
    seats: lobby.seats.filter((s) => !(s.id === botId && s.kind === 'bot')),
  };
}

export function updateSeatConnection(
  lobby: LobbyManagerState,
  seatId: PlayerId,
  connected: boolean,
  now: number
): LobbyManagerState {
  return {
    ...lobby,
    seats: lobby.seats.map((s) => (s.id === seatId ? { ...s, connected, lastSeen: now } : s)),
  };
}

export function updateSeatReady(
  lobby: LobbyManagerState,
  seatId: PlayerId,
  ready: boolean
): LobbyManagerState {
  return {
    ...lobby,
    seats: lobby.seats.map((s) => (s.id === seatId ? { ...s, ready } : s)),
  };
}

export function updateSeatName(
  lobby: LobbyManagerState,
  seatId: PlayerId,
  name: string
): LobbyManagerState {
  return {
    ...lobby,
    seats: lobby.seats.map((s) => (s.id === seatId ? { ...s, name } : s)),
  };
}

export function touchSeatLastSeen(
  lobby: LobbyManagerState,
  seatId: PlayerId,
  now: number
): LobbyManagerState {
  return {
    ...lobby,
    seats: lobby.seats.map((s) =>
      s.id === seatId ? { ...s, connected: true, lastSeen: now } : s
    ),
  };
}

export function rebindSeatSessionToken(
  lobby: LobbyManagerState,
  seatId: PlayerId,
  sessionToken: string,
  now: number
): LobbyManagerState {
  return {
    ...lobby,
    seats: lobby.seats.map((s) =>
      s.id === seatId ? { ...s, sessionToken, connected: true, lastSeen: now } : s
    ),
  };
}

// Reassigns a human seat's empire color. Fails if another human holds it; swaps with a bot seamlessly.
export function selectSeatColor(
  lobby: LobbyManagerState,
  seatId: PlayerId,
  color: ArmyColor
): LobbyManagerState | null {
  const actor = lobby.seats.find((s) => s.id === seatId);
  if (!actor) return null;
  if (actor.color === color) return lobby;

  const holder = lobby.seats.find((s) => s.color === color && s.id !== seatId);
  if (holder && holder.kind === 'human') {
    return null;
  }

  return {
    ...lobby,
    seats: lobby.seats.map((s) => {
      if (s.id === seatId) {
        return { ...s, color };
      }
      if (holder && s.id === holder.id && s.kind === 'bot') {
        const defaultName = `Bot ${EMPIRE_BY_COLOR[s.color].emperor}`;
        const nextName = s.name === defaultName ? `Bot ${EMPIRE_BY_COLOR[actor.color].emperor}` : s.name;
        return { ...s, color: actor.color, name: nextName };
      }
      return s;
    }),
  };
}

export function setLobbyStage(lobby: LobbyManagerState, stage: LobbyStage): LobbyManagerState {
  return {
    ...lobby,
    stage,
    seats: lobby.seats.map((s) => (s.kind === 'human' ? { ...s, ready: false } : s)),
  };
}

export function areAllHumansReady(lobby: LobbyManagerState): boolean {
  const humans = lobby.seats.filter((s) => s.kind === 'human');
  return humans.length > 0 && humans.every((s) => s.ready);
}

