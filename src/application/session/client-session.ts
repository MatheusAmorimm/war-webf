import type { ArmyColor, GameRules } from '@/domain/model/rules';
import type { PlayerId } from '@/domain/model/ids';
import type { RngPort } from '@/domain/ports';
import type { BotDifficulty } from '@/application/bots/bot-strategy';
import type { ClockPort, TimerHandle } from '@/application/ports/clock-port';
import type { Unsubscribe } from '@/application/ports/map-renderer-port';
import type { StoragePort } from '@/application/ports/storage-port';
import type { ClientTransportPort, TransportStatus } from '@/application/ports/transport-port';
import type {
  ChatMessage,
  ClientCommandIntent,
  ClientMessage,
  LobbyState,
  PlayerView,
  PresenceEntry,
  ServerMessage,
  VisibleEvent,
} from '@/application/protocol/messages';
import { parseServerEnvelope, wrapEnvelope } from '@/application/protocol/schemas';

const HEARTBEAT_INTERVAL_MS = 5000;
const HEARTBEAT_TIMEOUT_MS = 15_000;

export interface ClientSessionSnapshot {
  readonly status: TransportStatus;
  readonly seatId: PlayerId | null;
  readonly lobby: LobbyState | null;
  readonly view: PlayerView | null;
  readonly presence: readonly PresenceEntry[];
  readonly chat: readonly ChatMessage[];
  readonly lastEvents: readonly VisibleEvent[];
  readonly lastError: { readonly code: string; readonly message: string } | null;
}

export interface ClientSessionOptions {
  readonly roomCode: string;
  readonly playerName: string;
  readonly preferredColor: ArmyColor;
  readonly transport: ClientTransportPort;
  readonly clock: ClockPort;
  readonly storage: StoragePort;
  readonly rng: RngPort;
  readonly spectate?: boolean;
}

export function getSessionTokenKey(roomCode: string): string {
  return `war:token:${roomCode.toUpperCase()}`;
}

function generateSessionToken(rng: RngPort): string {
  const alphabet = 'abcdef0123456789';
  let token = '';
  for (let i = 0; i < 32; i++) {
    token += alphabet[rng.nextInt(0, alphabet.length - 1)] ?? '0';
  }
  return token;
}

export class ClientSession {
  private readonly roomCode: string;
  private playerName: string;
  private readonly preferredColor: ArmyColor;
  private readonly transport: ClientTransportPort;
  private readonly clock: ClockPort;
  private readonly sessionToken: string;
  private readonly spectate: boolean;

  private seq = 0;
  private lastActivityAt: number | null = null;
  private estimatedOneWayMs = 0;
  private heartbeatTimer: TimerHandle | null = null;
  private readonly listeners = new Set<(state: ClientSessionSnapshot) => void>();
  private readonly unsubscribers: Unsubscribe[] = [];

  private state: ClientSessionSnapshot = {
    status: 'connecting',
    seatId: null,
    lobby: null,
    view: null,
    presence: [],
    chat: [],
    lastEvents: [],
    lastError: null,
  };

  constructor(options: ClientSessionOptions) {
    this.roomCode = options.roomCode.toUpperCase();
    this.playerName = options.playerName;
    this.preferredColor = options.preferredColor;
    this.transport = options.transport;
    this.clock = options.clock;
    this.spectate = options.spectate ?? false;

    const tokenKey = getSessionTokenKey(this.roomCode);
    const existing = options.storage.getItem(tokenKey);
    if (existing && existing.length >= 16) {
      this.sessionToken = existing;
    } else {
      this.sessionToken = generateSessionToken(options.rng);
      options.storage.setItem(tokenKey, this.sessionToken);
    }

    // Subscribe to messages BEFORE status changes so synchronous transports receive welcome.
    this.unsubscribers.push(
      this.transport.onMessage((raw) => this.handleRawMessage(raw)),
      this.transport.onStatusChange((status, detail) => this.handleStatus(status, detail))
    );
  }

  getSnapshot(): ClientSessionSnapshot {
    return this.state;
  }

  subscribe(listener: (state: ClientSessionSnapshot) => void): Unsubscribe {
    this.listeners.add(listener);
    listener(this.state);
    return () => this.listeners.delete(listener);
  }

  private emit(patch: Partial<ClientSessionSnapshot>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }

  private send(msg: ClientMessage): void {
    this.transport.send(wrapEnvelope(msg));
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    const tick = () => {
      if (this.state.status !== 'open') return;
      if (
        this.lastActivityAt !== null &&
        this.clock.now() - this.lastActivityAt >= HEARTBEAT_TIMEOUT_MS
      ) {
        this.stopHeartbeat();
        this.emit({ status: 'connecting' });
        this.transport.reconnect?.();
        return;
      }
      this.send({ type: 'ping', t: this.clock.now() });
      this.heartbeatTimer = this.clock.setTimeout(tick, HEARTBEAT_INTERVAL_MS);
    };
    this.heartbeatTimer = this.clock.setTimeout(tick, HEARTBEAT_INTERVAL_MS);
  }

  requestReconnect(): void {
    this.stopHeartbeat();
    this.lastActivityAt = this.clock.now();
    this.emit({ status: 'connecting', lastError: null });
    this.transport.reconnect?.();
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer !== null) {
      this.clock.clearTimeout(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private handleStatus(status: TransportStatus, detail?: string): void {
    if (status === 'open') {
      this.lastActivityAt = this.clock.now();
      this.emit({ status, lastError: null });
      this.send({
        type: 'hello',
        roomCode: this.roomCode,
        sessionToken: this.sessionToken,
        name: this.playerName,
        preferredColor: this.preferredColor,
        ...(this.spectate ? { spectate: true } : {}),
      });
      this.startHeartbeat();
      return;
    }
    this.stopHeartbeat();
    this.emit({
      status,
      ...(detail ? { lastError: { code: 'TRANSPORT_ERROR', message: detail } } : {}),
    });
  }

  private handleRawMessage(raw: unknown): void {
    this.lastActivityAt = this.clock.now();
    const parsed = parseServerEnvelope(raw);
    if (!parsed.ok) {
      this.emit({
        lastError: { code: parsed.error.code, message: parsed.error.message },
      });
      return;
    }
    this.handleServerMessage(parsed.value);
  }

  // RN-71: Anchor authority-provided relative remaining time to the client's local clock
  // so inter-device clock skew never desynchronizes the turn countdown across players.
  private anchorViewTimer(view: PlayerView | null): PlayerView | null {
    if (!view) return null;
    if (view.turnRemainingMs === null) {
      return { ...view, turnDeadlineAt: null, turnRemainingMs: null };
    }
    if (typeof view.turnRemainingMs === 'number') {
      const adjustedMs = Math.max(0, view.turnRemainingMs - this.estimatedOneWayMs);
      return {
        ...view,
        turnDeadlineAt: this.clock.now() + adjustedMs,
        turnRemainingMs: adjustedMs,
      };
    }
    return view;
  }

  private handleServerMessage(msg: ServerMessage): void {
    switch (msg.type) {
      case 'welcome':
        this.emit({
          seatId: msg.seatId,
          lobby: msg.lobby,
          view: this.anchorViewTimer(msg.snapshot),
          lastError: null,
        });
        return;

      case 'lobby.state':
        this.emit({ lobby: msg.lobby });
        return;

      case 'game.snapshot':
        this.emit({ view: this.anchorViewTimer(msg.view), lastError: null });
        return;

      case 'game.events': {
        const localVersion = this.state.view?.version ?? null;
        if (localVersion !== null && msg.fromVersion !== localVersion && msg.toVersion > localVersion) {
          this.send({ type: 'sync.request', sinceVersion: localVersion });
        }
        this.emit({
          view: this.anchorViewTimer(msg.view),
          lastEvents: msg.events,
          lastError: null,
        });
        return;
      }

      case 'command.rejected':
        this.emit({
          lastError: {
            code: msg.code,
            message: `Jogada rejeitada (${msg.rule}: ${msg.code}).`,
          },
        });
        return;

      case 'chat.message':
        this.emit({ chat: [...this.state.chat.slice(-99), msg.message] });
        return;

      case 'presence':
        this.emit({ presence: msg.seats });
        return;

      case 'error':
        this.emit({ lastError: { code: msg.code, message: msg.message } });
        return;

      case 'pong': {
        const rtt = Math.max(0, this.clock.now() - msg.t);
        this.estimatedOneWayMs = Math.min(500, Math.round(rtt / 2));
        if (this.state.view !== null && msg.turnRemainingMs !== undefined) {
          const nextRemaining =
            msg.turnRemainingMs === null
              ? null
              : Math.max(0, msg.turnRemainingMs - this.estimatedOneWayMs);
          const nextDeadline = nextRemaining === null ? null : this.clock.now() + nextRemaining;
          const curDeadline = this.state.view.turnDeadlineAt;
          const nullChanged = (nextDeadline === null) !== (curDeadline === null);
          const drifted =
            nextDeadline !== null &&
            curDeadline !== null &&
            Math.abs(nextDeadline - curDeadline) > 250;
          if (nullChanged || drifted) {
            this.emit({
              view: {
                ...this.state.view,
                turnDeadlineAt: nextDeadline,
                turnRemainingMs: nextRemaining,
              },
              lastEvents: [],
            });
          }
        }
        return;
      }
    }
  }

  setReady(ready: boolean): void {
    this.send({ type: 'lobby.setReady', ready });
  }

  updateName(name: string): void {
    this.playerName = name;
    this.send({ type: 'lobby.updateName', name });
  }

  selectColor(color: ArmyColor): void {
    this.send({ type: 'lobby.selectColor', color });
  }

  openEmpireSelect(): void {
    this.send({ type: 'lobby.openEmpireSelect' });
  }

  backToGathering(): void {
    this.send({ type: 'lobby.backToGathering' });
  }

  updateRules(rules: Partial<GameRules>): void {
    this.send({ type: 'lobby.updateRules', rules });
  }

  addBot(difficulty?: BotDifficulty): void {
    this.send(
      difficulty === undefined
        ? { type: 'lobby.addBot' }
        : { type: 'lobby.addBot', difficulty }
    );
  }

  removeBot(botId: PlayerId): void {
    this.send({ type: 'lobby.removeBot', botId });
  }

  startGame(): void {
    this.send({ type: 'lobby.start' });
  }

  sendCommand(command: ClientCommandIntent): number {
    this.seq++;
    this.send({ type: 'command', seq: this.seq, command });
    return this.seq;
  }

  sendChat(text: string): void {
    this.send({ type: 'chat', text });
  }

  dispose(): void {
    this.stopHeartbeat();
    for (const unsub of this.unsubscribers) unsub();
    this.unsubscribers.length = 0;
    this.listeners.clear();
    this.transport.close();
  }
}
