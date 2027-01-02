import { CLASSIC_BOARD_INDEX } from '@/domain/board/classic-board';
import type { BoardIndex } from '@/domain/board/types';
import { applyCommand } from '@/domain/commands/apply-command';
import { applyOperatorCommand, type OperatorCommand } from '@/domain/commands/operator-actions';
import type { DomainEvent } from '@/domain/events/domain-event';
import type { GameState } from '@/domain/model/entities';
import type { RuleViolationCode } from '@/domain/model/errors';
import type { PlayerId } from '@/domain/model/ids';
import type { GameRules } from '@/domain/model/rules';
import type { RngPort } from '@/domain/ports';
import { createGame } from '@/domain/setup/create-game';
import { decideSafeBotCommand } from '@/application/bots/bot-runner';
import type { BotDifficulty, BotStrategy } from '@/application/bots/bot-strategy';
import { BOT_STRATEGIES } from '@/application/bots/strategies';
import type { ClockPort, TimerHandle } from '@/application/ports/clock-port';
import type { Unsubscribe } from '@/application/ports/map-renderer-port';
import type { StoragePort } from '@/application/ports/storage-port';
import { isBlockedName, moderateChatMessage } from '@/application/security/content-moderation';
import type { AuthorityTransportPort, ConnectionId } from '@/application/ports/transport-port';
import type {
  ChatMessage,
  ClientCommandIntent,
  ClientMessage,
  PresenceEntry,
  ServerMessage,
} from '@/application/protocol/messages';
import { parseClientEnvelope, wrapEnvelope } from '@/application/protocol/schemas';
import {
  addBotSeat,
  addHumanSeat,
  areAllHumansReady,
  createLobbyState,
  rebindSeatSessionToken,
  removeBotSeat,
  selectSeatColor,
  setLobbyStage,
  toPublicLobbyState,
  touchSeatLastSeen,
  updateSeatConnection,
  updateSeatName,
  updateSeatReady,
  type LobbyManagerState,
} from './lobby';
import { filterEventsForViewer, toPlayerView } from './player-view';

const MAX_EVENT_LOG = 250;
const MAX_CHAT_HISTORY = 100;
const DEFAULT_DISCONNECT_GRACE_SEC = 60;
const DEFAULT_BOT_DELAY_MS = 500;
const STALE_SEAT_MS = 20_000;
const COMMAND_RATE_LIMIT_PER_SEC = 20;
const CHAT_RATE_LIMIT_PER_SEC = 1;

interface StoredEventBatch {
  readonly fromVersion: number;
  readonly toVersion: number;
  readonly events: readonly DomainEvent[];
}

export interface AuthoritySnapshot {
  readonly roomCode: string;
  readonly lobby: LobbyManagerState;
  readonly gameState: GameState | null;
  readonly eventBatches: readonly StoredEventBatch[];
  readonly chatHistory: readonly ChatMessage[];
  readonly savedAt?: number;
}

export const SAVED_HOST_ROOM_TTL_MS = 12 * 60 * 60 * 1000;

export function isResumableAuthoritySnapshot(
  snapshot: AuthoritySnapshot | null | undefined,
  nowMs?: number,
  maxAgeMs = SAVED_HOST_ROOM_TTL_MS
): boolean {
  const gs = snapshot?.gameState;
  if (!gs) return false;
  if (gs.phase === 'gameOver' || gs.winner !== null) return false;

  const hostSeat = snapshot.lobby?.seats?.find((s) => s.isHost);
  if (hostSeat) {
    const hostPlayer = gs.players.find((p) => p.id === hostSeat.id);
    if (!hostPlayer || !hostPlayer.alive || hostPlayer.surrendered) {
      return false;
    }
  }

  if (!gs.players.some((p) => p.kind === 'human' && p.alive && !p.surrendered)) {
    return false;
  }

  if (
    typeof snapshot.savedAt === 'number' &&
    typeof nowMs === 'number' &&
    nowMs - snapshot.savedAt > maxAgeMs
  ) {
    return false;
  }

  return true;
}

export interface GameAuthorityOptions {
  readonly roomCode: string;
  readonly transport: AuthorityTransportPort;
  readonly rng: RngPort;
  readonly clock: ClockPort;
  readonly storage?: StoragePort;
  readonly initialRules?: Partial<GameRules>;
  readonly boardIndex?: BoardIndex;
  readonly botStrategies?: Readonly<Record<BotDifficulty, BotStrategy>>;
  readonly disconnectGraceSec?: number;
  readonly botDelayMs?: number;
  readonly canExecuteOperatorActions?: () => boolean;
}

export function getAutosaveStorageKey(roomCode: string): string {
  return `war:autosave:${roomCode.toUpperCase()}`;
}

export class GameAuthority {
  private readonly roomCode: string;
  private readonly transport: AuthorityTransportPort;
  private readonly rng: RngPort;
  private readonly clock: ClockPort;
  private readonly storage: StoragePort | undefined;
  private readonly boardIndex: BoardIndex;
  private readonly botStrategies: Readonly<Record<BotDifficulty, BotStrategy>>;
  private readonly disconnectGraceMs: number;
  private readonly botDelayMs: number;
  private readonly canExecuteOperatorActions: (() => boolean) | undefined;

  private lobby: LobbyManagerState;
  private gameState: GameState | null = null;
  private eventBatches: StoredEventBatch[] = [];
  private chatHistory: ChatMessage[] = [];

  // SEC-01: Authoritative identity map — connectionId -> seatId. Never trust payload actorId.
  private readonly connToSeat = new Map<ConnectionId, PlayerId>();
  private readonly seatToConn = new Map<PlayerId, ConnectionId>();
  private readonly spectatorConns = new Set<ConnectionId>();
  private readonly lastSeqBySeat = new Map<PlayerId, number>();
  private readonly cmdTimestamps = new Map<PlayerId, number[]>();
  private readonly lastChatAt = new Map<PlayerId, number>();

  private idCounter = 0;
  private botTimer: TimerHandle | null = null;
  private disconnectTimer: TimerHandle | null = null;
  private turnTimer: TimerHandle | null = null;
  private turnDeadlineAt: number | null = null;
  private lastTimedTurnKey: string | null = null;
  private readonly unsubscribers: Unsubscribe[] = [];
  private disposed = false;

  constructor(options: GameAuthorityOptions) {
    this.roomCode = options.roomCode.toUpperCase();
    this.transport = options.transport;
    this.rng = options.rng;
    this.clock = options.clock;
    this.storage = options.storage;
    this.boardIndex = options.boardIndex ?? CLASSIC_BOARD_INDEX;
    this.botStrategies = options.botStrategies ?? BOT_STRATEGIES;
    this.disconnectGraceMs = (options.disconnectGraceSec ?? DEFAULT_DISCONNECT_GRACE_SEC) * 1000;
    this.botDelayMs = options.botDelayMs ?? DEFAULT_BOT_DELAY_MS;
    this.canExecuteOperatorActions = options.canExecuteOperatorActions;
    this.lobby = createLobbyState(this.roomCode, options.initialRules);

    this.unsubscribers.push(
      this.transport.onMessage((connId, raw) => this.handleRawMessage(connId, raw)),
      this.transport.onDisconnect((connId) => this.handleDisconnect(connId))
    );
  }

  static restore(options: GameAuthorityOptions, snapshot: AuthoritySnapshot): GameAuthority {
    const authority = new GameAuthority(options);
    authority.loadSnapshot(snapshot);
    return authority;
  }

  exportSnapshot(): AuthoritySnapshot {
    return {
      roomCode: this.roomCode,
      lobby: this.lobby,
      gameState: this.gameState,
      eventBatches: this.eventBatches,
      chatHistory: this.chatHistory,
      savedAt: this.clock.now(),
    };
  }

  loadSnapshot(snapshot: AuthoritySnapshot): void {
    this.lobby = {
      ...snapshot.lobby,
      seats: snapshot.lobby.seats.map((s) =>
        s.kind === 'bot' ? s : { ...s, connected: false }
      ),
    };
    this.gameState = snapshot.gameState;
    this.eventBatches = [...snapshot.eventBatches];
    this.chatHistory = [...snapshot.chatHistory];
    this.connToSeat.clear();
    this.seatToConn.clear();
    this.spectatorConns.clear();
    this.turnDeadlineAt = null;
    this.lastTimedTurnKey = null;
    this.idCounter = snapshot.lobby.seats.length;
    this.scheduleAutomation();
  }

  getGameState(): GameState | null {
    return this.gameState;
  }

  // Strictly local to host/local authority; never exposed over WebRTC ClientMessage protocol.
  executeOperatorCommand(
    command: OperatorCommand
  ): { readonly ok: true } | { readonly ok: false; readonly message: string } {
    if (!this.canExecuteOperatorActions?.()) {
      return { ok: false, message: 'Acesso negado.' };
    }
    if (!this.gameState) {
      return { ok: false, message: 'Nenhuma partida em andamento.' };
    }
    const prevVersion = this.gameState.version;
    const res = applyOperatorCommand(this.gameState, command, this.boardIndex);
    if (!res.ok) {
      return { ok: false, message: res.error.details ?? res.error.code };
    }

    this.gameState = res.value.state;
    this.eventBatches.push({
      fromVersion: prevVersion,
      toVersion: this.gameState.version,
      events: res.value.events,
    });
    if (this.eventBatches.length > MAX_EVENT_LOG) {
      this.eventBatches.shift();
    }

    this.refreshTurnDeadline();
    this.broadcastEvents(prevVersion, this.gameState.version, res.value.events);
    this.persistAutosave();
    this.scheduleAutomation();
    return { ok: true };
  }

  getPublicLobby() {
    return toPublicLobbyState(this.lobby);
  }

  dispose(): void {
    this.disposed = true;
    this.clearTimers();
    for (const unsub of this.unsubscribers) unsub();
    this.unsubscribers.length = 0;
  }

  private clearTimers(): void {
    if (this.botTimer !== null) {
      this.clock.clearTimeout(this.botTimer);
      this.botTimer = null;
    }
    if (this.disconnectTimer !== null) {
      this.clock.clearTimeout(this.disconnectTimer);
      this.disconnectTimer = null;
    }
    if (this.turnTimer !== null) {
      this.clock.clearTimeout(this.turnTimer);
      this.turnTimer = null;
    }
  }

  private nextId(prefix: string): string {
    this.idCounter++;
    return `${prefix}_${this.idCounter}`;
  }

  private sendToConn(connId: ConnectionId, message: ServerMessage): void {
    this.transport.send(connId, wrapEnvelope(message));
  }

  private broadcastMessage(message: ServerMessage): void {
    this.transport.broadcast(wrapEnvelope(message));
  }

  private persistAutosave(): void {
    if (!this.storage) return;
    try {
      const key = getAutosaveStorageKey(this.roomCode);
      if (!this.gameState) return;
      const snapshot = this.exportSnapshot();
      if (!isResumableAuthoritySnapshot(snapshot, this.clock.now())) {
        this.storage.removeItem(key);
        return;
      }
      this.storage.setItem(key, JSON.stringify(snapshot));
    } catch {
      // Storage quota errors must never crash an active match.
    }
  }

  private checkCommandRateLimit(seatId: PlayerId): boolean {
    const now = this.clock.now();
    const history = (this.cmdTimestamps.get(seatId) ?? []).filter((t) => now - t < 1000);
    if (history.length >= COMMAND_RATE_LIMIT_PER_SEC) {
      this.cmdTimestamps.set(seatId, history);
      return false;
    }
    history.push(now);
    this.cmdTimestamps.set(seatId, history);
    return true;
  }

  private checkChatRateLimit(seatId: PlayerId): boolean {
    const now = this.clock.now();
    const last = this.lastChatAt.get(seatId) ?? -Infinity;
    if (now - last < 1000 / CHAT_RATE_LIMIT_PER_SEC) {
      return false;
    }
    this.lastChatAt.set(seatId, now);
    return true;
  }

  private handleRawMessage(connId: ConnectionId, raw: unknown): void {
    if (this.disposed) return;
    const parsed = parseClientEnvelope(raw);
    if (!parsed.ok) {
      this.sendToConn(connId, {
        type: 'error',
        code: parsed.error.code,
        message: parsed.error.message,
      });
      return;
    }
    this.handleMessage(connId, parsed.value);
  }

  private handleMessage(connId: ConnectionId, msg: ClientMessage): void {
    if (msg.type === 'ping') {
      const pingSeatId = this.connToSeat.get(connId);
      if (pingSeatId) {
        this.lobby = touchSeatLastSeen(this.lobby, pingSeatId, this.clock.now());
      }
      // Guard against background-tab timer throttling stalling an overdue human turn on the host.
      if (
        this.gameState &&
        this.gameState.phase !== 'gameOver' &&
        this.turnDeadlineAt !== null &&
        this.clock.now() >= this.turnDeadlineAt
      ) {
        const current = this.gameState.players[this.gameState.currentPlayerIndex];
        if (current && current.kind === 'human') {
          this.handleTurnTimeout(current.id);
        }
      }
      this.sendToConn(connId, {
        type: 'pong',
        t: msg.t,
        turnRemainingMs: this.getTurnRemainingMs(),
      });
      return;
    }

    if (msg.type === 'hello') {
      this.handleHello(connId, msg);
      return;
    }

    const seatId = this.connToSeat.get(connId);
    if (!seatId) {
      this.sendToConn(connId, {
        type: 'error',
        code: 'UNAUTHENTICATED',
        message: 'Envie hello antes de interagir com a sala.',
      });
      return;
    }

    const seat = this.lobby.seats.find((s) => s.id === seatId);
    if (!seat) return;
    this.lobby = touchSeatLastSeen(this.lobby, seatId, this.clock.now());

    switch (msg.type) {
      case 'lobby.setReady':
        if (this.lobby.started) return;
        this.lobby = updateSeatReady(this.lobby, seatId, msg.ready);
        this.broadcastLobbyState();
        this.persistAutosave();
        return;

      case 'lobby.updateName':
        if (this.lobby.started) return;
        if (isBlockedName(msg.name)) {
          this.sendToConn(connId, {
            type: 'error',
            code: 'NAME_BLOCKED',
            message: 'Este nome não é permitido pelas regras de comunidade.',
          });
          return;
        }
        this.lobby = updateSeatName(this.lobby, seatId, msg.name);
        this.broadcastLobbyState();
        this.persistAutosave();
        return;

      case 'lobby.selectColor': {
        if (this.lobby.started || this.lobby.stage !== 'empireSelect') return;
        const updated = selectSeatColor(this.lobby, seatId, msg.color);
        if (!updated) {
          this.sendToConn(connId, {
            type: 'error',
            code: 'COLOR_TAKEN',
            message: 'Este império já foi escolhido por outro jogador.',
          });
          return;
        }
        this.lobby = updated;
        this.broadcastLobbyState();
        this.persistAutosave();
        return;
      }

      case 'lobby.openEmpireSelect':
        if (this.lobby.started || !seat.isHost || this.lobby.stage !== 'gathering') return;
        if (this.lobby.seats.length < this.lobby.rules.minPlayers) {
          this.sendToConn(connId, {
            type: 'error',
            code: 'NOT_ENOUGH_PLAYERS',
            message: `São necessários pelo menos ${this.lobby.rules.minPlayers} jogadores para avançar.`,
          });
          return;
        }
        if (!areAllHumansReady(this.lobby)) {
          this.sendToConn(connId, {
            type: 'error',
            code: 'PLAYERS_NOT_READY',
            message: 'Todos os jogadores precisam confirmar antes de escolher os impérios.',
          });
          return;
        }
        this.lobby = setLobbyStage(this.lobby, 'empireSelect');
        this.broadcastLobbyState();
        this.persistAutosave();
        return;

      case 'lobby.backToGathering':
        if (this.lobby.started || !seat.isHost || this.lobby.stage !== 'empireSelect') return;
        this.lobby = setLobbyStage(this.lobby, 'gathering');
        this.broadcastLobbyState();
        this.persistAutosave();
        return;

      case 'lobby.updateRules':
        if (this.lobby.started || !seat.isHost) return;
        this.lobby = {
          ...this.lobby,
          rules: Object.freeze({ ...this.lobby.rules, ...msg.rules }),
        };
        this.broadcastLobbyState();
        return;

      case 'lobby.addBot': {
        if (this.lobby.started || !seat.isHost) return;
        const added = addBotSeat(
          this.lobby,
          msg.difficulty ?? 'normal',
          this.clock.now(),
          () => this.nextId('bot')
        );
        if (!added) {
          this.sendToConn(connId, {
            type: 'error',
            code: 'ROOM_FULL',
            message: 'A sala está lotada (máx. 6 jogadores).',
          });
          return;
        }
        this.lobby = added.lobby;
        this.broadcastLobbyState();
        return;
      }

      case 'lobby.removeBot':
        if (this.lobby.started || !seat.isHost) return;
        this.lobby = removeBotSeat(this.lobby, msg.botId);
        this.broadcastLobbyState();
        return;

      case 'lobby.start':
        if (this.lobby.started || !seat.isHost) return;
        if (this.lobby.stage === 'empireSelect' && !areAllHumansReady(this.lobby)) {
          this.sendToConn(connId, {
            type: 'error',
            code: 'PLAYERS_NOT_READY',
            message: 'Todos os jogadores precisam confirmar seu império antes de iniciar.',
          });
          return;
        }
        this.handleStartGame(connId);
        return;

      case 'command':
        this.handleCommand(connId, seatId, msg.seq, msg.command);
        return;

      case 'chat':
        this.handleChat(seatId, seat.name, seat.color, msg.text);
        return;

      case 'sync.request':
        this.handleSyncRequest(connId, seatId, msg.sinceVersion);
        return;
    }
  }

  private handleHello(
    connId: ConnectionId,
    msg: Extract<ClientMessage, { readonly type: 'hello' }>
  ): void {
    if (msg.roomCode !== this.roomCode) {
      this.sendToConn(connId, {
        type: 'error',
        code: 'WRONG_ROOM',
        message: 'Código de sala inválido.',
      });
      return;
    }

    // Spectator mode: read-only projection, never added to connToSeat (cannot send commands).
    if (msg.spectate === true) {
      this.spectatorConns.add(connId);
      const snapshot = this.gameState ? this.buildPlayerView('spectator') : null;
      this.sendToConn(connId, {
        type: 'welcome',
        seatId: null,
        lobby: toPublicLobbyState(this.lobby),
        snapshot,
      });
      return;
    }

    // RN-72: Reconnect existing human seat by secret sessionToken (primary path).
    const existingByToken = this.lobby.seats.find(
      (s) => s.kind === 'human' && s.sessionToken === msg.sessionToken
    );
    if (existingByToken) {
      this.reattachSeatConnection(connId, existingByToken.id, msg.name);
      return;
    }

    // RN-72 fallback: if a started match lost local storage/sessionToken (e.g. incognito or new device),
    // safely rebind ONLY a disconnected/stale seat with a unique exact name match.
    if (this.lobby.started) {
      const normalizedName = msg.name.trim().toLowerCase();
      const now = this.clock.now();
      const candidates = normalizedName
        ? this.lobby.seats.filter(
            (s) =>
              s.kind === 'human' &&
              s.name.trim().toLowerCase() === normalizedName &&
              (!s.connected || now - s.lastSeen >= STALE_SEAT_MS)
          )
        : [];
      if (candidates.length === 1) {
        const seat = candidates[0];
        if (seat) {
          this.lobby = rebindSeatSessionToken(this.lobby, seat.id, msg.sessionToken, now);
          this.reattachSeatConnection(connId, seat.id, msg.name);
          this.persistAutosave();
          return;
        }
      }
      this.sendToConn(connId, {
        type: 'error',
        code: 'GAME_ALREADY_STARTED',
        message:
          'Esta partida já está em andamento. Para reconectar de outro navegador/aparelho, use exatamente o mesmo nome.',
      });
      return;
    }

    const safeName = isBlockedName(msg.name) ? 'Comandante' : msg.name;
    const added = addHumanSeat(this.lobby, {
      sessionToken: msg.sessionToken,
      name: safeName,
      preferredColor: msg.preferredColor,
      now: this.clock.now(),
      makeId: () => this.nextId('p'),
    });
    if (!added) {
      this.sendToConn(connId, {
        type: 'error',
        code: 'ROOM_FULL',
        message: 'A sala está lotada (máx. 6 jogadores).',
      });
      return;
    }

    this.lobby = added.lobby;
    this.connToSeat.set(connId, added.seat.id);
    this.seatToConn.set(added.seat.id, connId);
    this.sendToConn(connId, {
      type: 'welcome',
      seatId: added.seat.id,
      lobby: toPublicLobbyState(this.lobby),
      snapshot: null,
    });
    this.broadcastLobbyState();
    this.broadcastPresence();
    this.persistAutosave();
  }

  private reattachSeatConnection(connId: ConnectionId, seatId: PlayerId, incomingName: string): void {
    const existing = this.lobby.seats.find((s) => s.id === seatId);
    if (!existing) return;
    const oldConn = this.seatToConn.get(seatId);
    if (oldConn && oldConn !== connId) {
      this.connToSeat.delete(oldConn);
    }
    this.connToSeat.set(connId, seatId);
    this.seatToConn.set(seatId, connId);
    // Reset per-seat idempotency/rate-limit counters so a reconnecting ClientSession starting at seq=0 isn't silently dropped.
    this.lastSeqBySeat.delete(seatId);
    this.cmdTimestamps.delete(seatId);
    this.lobby = updateSeatConnection(this.lobby, seatId, true, this.clock.now());
    if (!this.lobby.started && existing.name !== incomingName && !isBlockedName(incomingName)) {
      this.lobby = updateSeatName(this.lobby, seatId, incomingName);
    }

    const snapshot = this.gameState ? this.buildPlayerView(seatId) : null;
    this.sendToConn(connId, {
      type: 'welcome',
      seatId,
      lobby: toPublicLobbyState(this.lobby),
      snapshot,
    });
    this.broadcastPresence();
    if (!this.lobby.started) {
      this.broadcastLobbyState();
    }
    this.scheduleAutomation();
  }

  private handleDisconnect(connId: ConnectionId): void {
    if (this.spectatorConns.delete(connId)) {
      return;
    }
    const seatId = this.connToSeat.get(connId);
    if (!seatId) return;
    this.connToSeat.delete(connId);
    if (this.seatToConn.get(seatId) === connId) {
      this.seatToConn.delete(seatId);
    }
    this.lobby = updateSeatConnection(this.lobby, seatId, false, this.clock.now());
    this.broadcastPresence();
    if (!this.lobby.started) {
      this.broadcastLobbyState();
    }
    this.persistAutosave();
    this.scheduleAutomation();
  }

  private handleStartGame(hostConnId: ConnectionId): void {
    const created = createGame(
      {
        players: this.lobby.seats.map((s) => ({
          id: s.id,
          name: s.name,
          color: s.color,
          kind: s.kind,
        })),
        rules: this.lobby.rules,
      },
      this.rng,
      this.boardIndex
    );

    if (!created.ok) {
      this.sendToConn(hostConnId, {
        type: 'error',
        code: created.error.code,
        message: created.error.details ?? 'Não foi possível iniciar a partida.',
      });
      return;
    }

    this.lobby = { ...this.lobby, started: true };
    this.gameState = created.value.state;
    this.eventBatches = [
      { fromVersion: 0, toVersion: 0, events: created.value.events },
    ];
    this.broadcastLobbyState();
    this.refreshTurnDeadline();
    this.broadcastSnapshots();
    this.persistAutosave();
    this.scheduleAutomation();
  }

  private handleCommand(
    connId: ConnectionId,
    seatId: PlayerId,
    seq: number,
    intent: ClientCommandIntent
  ): void {
    if (!this.gameState) return;

    // Idempotency guard per seat.
    const lastSeq = this.lastSeqBySeat.get(seatId) ?? 0;
    if (seq <= lastSeq) {
      this.sendToConn(connId, {
        type: 'game.snapshot',
        version: this.gameState.version,
        view: this.buildPlayerView(seatId),
      });
      return;
    }

    if (!this.checkCommandRateLimit(seatId)) {
      this.sendToConn(connId, {
        type: 'error',
        code: 'RATE_LIMITED',
        message: 'Muitos comandos em sequência. Aguarde um instante.',
      });
      return;
    }

    const result = this.executeIntent(seatId, intent);
    if (!result.ok) {
      this.sendToConn(connId, {
        type: 'command.rejected',
        seq,
        code: result.code,
        rule: result.rule,
      });
      return;
    }

    this.lastSeqBySeat.set(seatId, seq);
  }

  private executeIntent(
    actorId: PlayerId,
    intent: ClientCommandIntent
  ):
    | { readonly ok: true }
    | { readonly ok: false; readonly code: RuleViolationCode; readonly rule: string } {
    if (!this.gameState) {
      return { ok: false, code: 'GAME_OVER', rule: 'RN-51' };
    }
    const prevVersion = this.gameState.version;
    const res = applyCommand(
      this.gameState,
      { ...intent, actorId },
      this.rng,
      this.boardIndex
    );
    if (!res.ok) {
      return { ok: false, code: res.error.code, rule: res.error.rule };
    }

    this.gameState = res.value.state;
    this.eventBatches.push({
      fromVersion: prevVersion,
      toVersion: this.gameState.version,
      events: res.value.events,
    });
    if (this.eventBatches.length > MAX_EVENT_LOG) {
      this.eventBatches.shift();
    }

    this.refreshTurnDeadline();
    this.broadcastEvents(prevVersion, this.gameState.version, res.value.events);
    this.persistAutosave();
    this.scheduleAutomation();
    return { ok: true };
  }

  private handleChat(
    seatId: PlayerId,
    fromName: string,
    color: ChatMessage['color'],
    text: string
  ): void {
    if (!this.checkChatRateLimit(seatId)) return;
    const moderated = moderateChatMessage(text);
    if (!moderated.allowed) {
      const connId = this.seatToConn.get(seatId);
      if (connId) {
        this.sendToConn(connId, {
          type: 'error',
          code: 'CHAT_BLOCKED',
          message: 'Mensagem bloqueada por conter linguagem imprópria.',
        });
      }
      return;
    }
    const message: ChatMessage = {
      id: this.nextId('chat'),
      fromId: seatId,
      fromName,
      color,
      text: moderated.text,
      at: this.clock.now(),
    };
    this.chatHistory.push(message);
    if (this.chatHistory.length > MAX_CHAT_HISTORY) {
      this.chatHistory.shift();
    }
    this.broadcastMessage({ type: 'chat.message', message });
  }

  private handleSyncRequest(connId: ConnectionId, seatId: PlayerId, sinceVersion: number): void {
    if (!this.gameState) return;
    const missing = this.eventBatches.filter((b) => b.fromVersion >= sinceVersion);
    if (missing.length === 0 || (missing[0]?.fromVersion ?? 0) !== sinceVersion) {
      this.sendToConn(connId, {
        type: 'game.snapshot',
        version: this.gameState.version,
        view: this.buildPlayerView(seatId),
      });
      return;
    }

    const revealAll = this.gameState.winner !== null;
    const merged = missing.flatMap((b) => b.events);
    this.sendToConn(connId, {
      type: 'game.events',
      fromVersion: sinceVersion,
      toVersion: this.gameState.version,
      events: filterEventsForViewer(merged, seatId, revealAll),
      view: this.buildPlayerView(seatId),
    });
  }

  private broadcastLobbyState(): void {
    this.broadcastMessage({ type: 'lobby.state', lobby: toPublicLobbyState(this.lobby) });
  }

  private broadcastPresence(): void {
    const seats: PresenceEntry[] = this.lobby.seats.map((s) => ({
      seatId: s.id,
      connected: s.kind === 'bot' ? true : s.connected,
      lastSeen: s.lastSeen,
    }));
    this.broadcastMessage({ type: 'presence', seats });
  }

  private getTurnRemainingMs(): number | null {
    if (this.turnDeadlineAt === null) return null;
    return Math.max(0, this.turnDeadlineAt - this.clock.now());
  }

  private buildPlayerView(viewer: PlayerId | 'spectator') {
    if (!this.gameState) {
      throw new Error('Cannot build PlayerView without an active game state.');
    }
    return toPlayerView(
      this.gameState,
      viewer,
      this.turnDeadlineAt,
      this.getTurnRemainingMs()
    );
  }

  private broadcastSnapshots(): void {
    if (!this.gameState) return;
    for (const [seatId, connId] of this.seatToConn.entries()) {
      this.sendToConn(connId, {
        type: 'game.snapshot',
        version: this.gameState.version,
        view: this.buildPlayerView(seatId),
      });
    }
    for (const connId of this.spectatorConns) {
      this.sendToConn(connId, {
        type: 'game.snapshot',
        version: this.gameState.version,
        view: this.buildPlayerView('spectator'),
      });
    }
  }

  private broadcastEvents(
    fromVersion: number,
    toVersion: number,
    events: readonly DomainEvent[]
  ): void {
    if (!this.gameState) return;
    const revealAll = this.gameState.winner !== null;
    for (const [seatId, connId] of this.seatToConn.entries()) {
      this.sendToConn(connId, {
        type: 'game.events',
        fromVersion,
        toVersion,
        events: filterEventsForViewer(events, seatId, revealAll),
        view: this.buildPlayerView(seatId),
      });
    }
    for (const connId of this.spectatorConns) {
      this.sendToConn(connId, {
        type: 'game.events',
        fromVersion,
        toVersion,
        events: filterEventsForViewer(events, 'spectator', revealAll),
        view: this.buildPlayerView('spectator'),
      });
    }
  }

  // RN-71: Maintain turnDeadlineAt strictly for human turns when turnTimeLimitSec is configured.
  private refreshTurnDeadline(): void {
    if (!this.gameState || this.gameState.phase === 'gameOver') {
      this.turnDeadlineAt = null;
      this.lastTimedTurnKey = null;
      return;
    }
    const limitSec = this.gameState.rules.turnTimeLimitSec;
    const current = this.gameState.players[this.gameState.currentPlayerIndex];
    if (limitSec === null || !current || current.kind === 'bot') {
      this.turnDeadlineAt = null;
      this.lastTimedTurnKey = null;
      return;
    }
    const turnKey = `${this.gameState.round}:${this.gameState.currentPlayerIndex}:${current.id}`;
    if (turnKey !== this.lastTimedTurnKey) {
      this.lastTimedTurnKey = turnKey;
      this.turnDeadlineAt = this.clock.now() + limitSec * 1000;
    }
  }

  private scheduleAutomation(): void {
    this.clearTimers();
    if (this.disposed || !this.gameState || this.gameState.phase === 'gameOver') {
      this.turnDeadlineAt = null;
      this.lastTimedTurnKey = null;
      return;
    }

    const currentPlayer = this.gameState.players[this.gameState.currentPlayerIndex];
    if (!currentPlayer) return;
    const seat = this.lobby.seats.find((s) => s.id === currentPlayer.id);
    if (!seat) return;

    if (seat.kind === 'bot') {
      this.botTimer = this.clock.setTimeout(() => {
        this.botTimer = null;
        this.runBotStep(seat.id, this.botStrategies[seat.botDifficulty ?? 'normal']);
      }, this.botDelayMs);
      return;
    }

    // RN-71: Optional turn timer for human players.
    this.refreshTurnDeadline();
    if (this.turnDeadlineAt !== null) {
      const remainingMs = Math.max(0, this.turnDeadlineAt - this.clock.now());
      this.turnTimer = this.clock.setTimeout(() => {
        this.turnTimer = null;
        this.handleTurnTimeout(seat.id);
      }, remainingMs);
    }

    // RN-70 / BUG-02: Disconnected human falls back to caretaker bot after grace period.
    if (!seat.connected) {
      this.disconnectTimer = this.clock.setTimeout(() => {
        this.disconnectTimer = null;
        this.runBotStep(seat.id, this.botStrategies.caretaker);
      }, this.disconnectGraceMs);
    }
  }

  // RN-71: Finish the timed-out human's turn safely using the conservative caretaker bot.
  private handleTurnTimeout(timedOutSeatId: PlayerId): void {
    for (let guard = 0; guard < 30; guard++) {
      if (this.disposed || !this.gameState || this.gameState.phase === 'gameOver') return;
      const current = this.gameState.players[this.gameState.currentPlayerIndex];
      if (!current || current.id !== timedOutSeatId) return;

      const decision = decideSafeBotCommand(
        this.gameState,
        timedOutSeatId,
        this.botStrategies.caretaker,
        { boardIndex: this.boardIndex, rng: this.rng }
      );
      const outcome = this.executeIntent(timedOutSeatId, decision.intent);
      if (!outcome.ok) return;
    }
  }

  private runBotStep(seatId: PlayerId, strategy: BotStrategy): void {
    if (this.disposed || !this.gameState || this.gameState.phase === 'gameOver') return;
    const current = this.gameState.players[this.gameState.currentPlayerIndex];
    if (!current || current.id !== seatId) return;

    const decision = decideSafeBotCommand(this.gameState, seatId, strategy, {
      boardIndex: this.boardIndex,
      rng: this.rng,
    });
    this.executeIntent(seatId, decision.intent);
  }
}
