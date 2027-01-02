import Peer, { type DataConnection } from 'peerjs';
import type { Unsubscribe } from '@/application/ports/map-renderer-port';
import type {
  AuthorityTransportPort,
  ClientTransportPort,
  ConnectionId,
  TransportStatus,
} from '@/application/ports/transport-port';
import { DEFAULT_STUN_SERVERS } from './ice-config';

const SIGNALING_PING_INTERVAL_MS = 5_000;
const HOST_READY_TIMEOUT_MS = 12_000;
const HOST_RECONNECT_DELAYS_MS = [1_000, 2_000, 4_000, 6_000] as const;
const CLIENT_INITIAL_RETRY_DELAYS_MS = [1_200, 2_000, 3_000] as const; // up to 4 total attempts
const CLIENT_MIDGAME_RETRY_DELAYS_MS = [
  1_200, 2_000, 3_000, 5_000, 7_000, 10_000, 10_000, 10_000,
] as const; // up to 9 attempts after a live drop
export const CLIENT_OPEN_TIMEOUT_MS = 12_000;
export const PEER_SIGNALING_OPEN_TIMEOUT_MS = 10_000;

const RECOVERABLE_PEER_ERRORS = new Set([
  'network',
  'server-error',
  'socket-error',
  'socket-closed',
]);

export function buildHostPeerId(roomCode: string): string {
  return `fronteira-global-${roomCode.trim().toUpperCase()}`;
}

export class PeerJsHostTransport implements AuthorityTransportPort {
  private readonly peer: Peer;
  private readonly connections = new Map<ConnectionId, DataConnection>();
  private readonly messageHandlers = new Set<(connId: ConnectionId, raw: unknown) => void>();
  private readonly disconnectHandlers = new Set<(connId: ConnectionId) => void>();
  private closed = false;
  private reconnectAttempts = 0;
  private reconnectTimer: number | null = null;
  readonly ready: Promise<string>;

  private readonly tryReconnectNow = () => {
    if (this.closed || this.peer.destroyed || !this.peer.disconnected) return;
    try {
      this.peer.reconnect();
    } catch {
      // Fall through to schedule a retry timer.
    }
    this.scheduleReconnect();
  };

  private readonly onVisibilityChange = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      this.tryReconnectNow();
    }
  };

  constructor(roomCode: string, iceServers: readonly RTCIceServer[] = DEFAULT_STUN_SERVERS) {
    this.peer = new Peer(buildHostPeerId(roomCode), {
      pingInterval: SIGNALING_PING_INTERVAL_MS,
      config: { iceServers: [...iceServers] },
    });

    this.ready = new Promise((resolve, reject) => {
      let settled = false;
      const timer =
        typeof window !== 'undefined'
          ? window.setTimeout(() => {
              if (settled) return;
              settled = true;
              reject(new Error('Tempo limite ao registrar sala no servidor de sinalização.'));
            }, HOST_READY_TIMEOUT_MS)
          : null;

      const clearReadyTimer = () => {
        if (timer !== null && typeof window !== 'undefined') {
          window.clearTimeout(timer);
        }
      };

      this.peer.once('open', (id) => {
        if (settled) return;
        settled = true;
        clearReadyTimer();
        this.reconnectAttempts = 0;
        resolve(id);
      });

      this.peer.once('error', (err) => {
        if (settled) return;
        settled = true;
        clearReadyTimer();
        reject(err);
      });
    });

    this.peer.on('open', () => {
      this.reconnectAttempts = 0;
      this.clearReconnectTimer();
    });

    this.peer.on('disconnected', () => {
      if (!this.closed && !this.peer.destroyed) {
        this.scheduleReconnect();
      }
    });

    this.peer.on('error', (err) => {
      if (!this.closed && !this.peer.destroyed && RECOVERABLE_PEER_ERRORS.has(err.type)) {
        this.scheduleReconnect();
      }
    });

    this.peer.on('connection', (conn) => this.attachConnection(conn));

    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.tryReconnectNow);
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.onVisibilityChange);
    }
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private scheduleReconnect(): void {
    if (this.closed || this.peer.destroyed || this.reconnectTimer !== null) return;
    if (typeof window === 'undefined') return;
    const idx = Math.min(this.reconnectAttempts, HOST_RECONNECT_DELAYS_MS.length - 1);
    const delay = HOST_RECONNECT_DELAYS_MS[idx] ?? 6_000;
    this.reconnectAttempts++;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.tryReconnectNow();
    }, delay);
  }

  private attachConnection(conn: DataConnection): void {
    const connId = conn.peer;
    const prev = this.connections.get(connId);
    if (prev && prev !== conn) {
      try {
        prev.close();
      } catch {
        // Ignore close errors on superseded connections.
      }
    }
    this.connections.set(connId, conn);

    conn.on('data', (data) => {
      for (const handler of this.messageHandlers) {
        handler(connId, data);
      }
    });

    const handleClose = () => {
      if (this.connections.get(connId) !== conn) return;
      this.connections.delete(connId);
      for (const handler of this.disconnectHandlers) {
        handler(connId);
      }
    };

    conn.on('close', handleClose);
    conn.on('error', handleClose);
  }

  onMessage(handler: (connId: ConnectionId, raw: unknown) => void): Unsubscribe {
    this.messageHandlers.add(handler);
    return () => this.messageHandlers.delete(handler);
  }

  onDisconnect(handler: (connId: ConnectionId) => void): Unsubscribe {
    this.disconnectHandlers.add(handler);
    return () => this.disconnectHandlers.delete(handler);
  }

  send(connId: ConnectionId, message: unknown): void {
    const conn = this.connections.get(connId);
    if (conn?.open) {
      conn.send(message);
    }
  }

  broadcast(message: unknown): void {
    for (const conn of this.connections.values()) {
      if (conn.open) {
        conn.send(message);
      }
    }
  }

  close(): void {
    this.closed = true;
    this.clearReconnectTimer();
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', this.tryReconnectNow);
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.onVisibilityChange);
    }
    for (const conn of this.connections.values()) {
      conn.close();
    }
    this.connections.clear();
    this.peer.destroy();
  }
}

export class PeerJsClientTransport implements ClientTransportPort {
  private peer: Peer;
  private readonly hostPeerId: string;
  private readonly iceServers: readonly RTCIceServer[];
  private conn: DataConnection | null = null;
  private status: TransportStatus = 'connecting';
  private lastDetail: string | undefined;
  private closed = false;
  private openedOnce = false;
  private retryCount = 0;
  private retryTimer: number | null = null;
  private openTimeoutTimer: number | null = null;
  private signalingTimeoutTimer: number | null = null;
  private readonly messageHandlers = new Set<(raw: unknown) => void>();
  private readonly statusHandlers = new Set<(status: TransportStatus, detail?: string) => void>();

  private readonly onOnline = () => {
    if (this.openedOnce && !this.closed && !this.conn?.open) {
      this.reconnect();
    }
  };

  private readonly onVisibilityChange = () => {
    if (
      typeof document !== 'undefined' &&
      document.visibilityState === 'visible' &&
      this.openedOnce &&
      !this.closed &&
      !this.conn?.open
    ) {
      this.reconnect();
    }
  };

  constructor(roomCode: string, iceServers: readonly RTCIceServer[] = DEFAULT_STUN_SERVERS) {
    this.hostPeerId = buildHostPeerId(roomCode);
    this.iceServers = [...iceServers];
    this.peer = this.createClientPeer();

    if (typeof window !== 'undefined') {
      window.addEventListener('online', this.onOnline);
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.onVisibilityChange);
    }
  }

  private createClientPeer(): Peer {
    this.clearSignalingTimer();
    const peer = new Peer({
      pingInterval: SIGNALING_PING_INTERVAL_MS,
      config: { iceServers: [...this.iceServers] },
    });

    if (typeof window !== 'undefined') {
      this.signalingTimeoutTimer = window.setTimeout(() => {
        if (this.closed || this.peer !== peer || peer.open) return;
        this.scheduleRetryOrFail('network');
      }, PEER_SIGNALING_OPEN_TIMEOUT_MS);
    }

    peer.on('open', () => {
      if (this.closed || this.peer !== peer) return;
      this.clearSignalingTimer();
      if (!this.conn?.open) {
        this.connectToHost();
      }
    });

    peer.on('disconnected', () => {
      if (this.closed || this.peer !== peer || peer.destroyed) return;
      try {
        peer.reconnect();
      } catch {
        // Ignore synchronous reconnect failures while browser switches network.
      }
    });

    peer.on('error', (err) => {
      if (this.closed || this.peer !== peer) return;
      if (err.type === 'peer-unavailable') {
        this.scheduleRetryOrFail('peer-unavailable');
        return;
      }
      if (RECOVERABLE_PEER_ERRORS.has(err.type)) {
        if (this.openedOnce) {
          this.scheduleRetryOrFail(err.type);
          return;
        }
        try {
          if (peer.disconnected && !peer.destroyed) {
            peer.reconnect();
          }
        } catch {
          // Ignore recoverable signaling error while retrying.
        }
        return;
      }
      this.clearTimers();
      this.setStatus('error', err.type);
    });

    return peer;
  }

  private clearOpenTimer(): void {
    if (this.openTimeoutTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.openTimeoutTimer);
      this.openTimeoutTimer = null;
    }
  }

  private clearRetryTimer(): void {
    if (this.retryTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
  }

  private clearSignalingTimer(): void {
    if (this.signalingTimeoutTimer !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.signalingTimeoutTimer);
      this.signalingTimeoutTimer = null;
    }
  }

  private clearTimers(): void {
    this.clearOpenTimer();
    this.clearRetryTimer();
    this.clearSignalingTimer();
  }

  private recreateClientPeer(): void {
    if (this.conn) {
      try {
        this.conn.close();
      } catch {
        // Ignore close errors while tearing down stale connection.
      }
      this.conn = null;
    }
    try {
      this.peer.destroy();
    } catch {
      // Ignore destroy errors on wedged Peer instances.
    }
    this.peer = this.createClientPeer();
  }

  private connectToHost(): void {
    if (this.closed) return;
    this.clearOpenTimer();

    if (this.peer.destroyed || this.peer.disconnected || !this.peer.open) {
      this.recreateClientPeer();
      return;
    }

    if (this.conn) {
      try {
        this.conn.close();
      } catch {
        // Ignore close errors on failed attempts.
      }
      this.conn = null;
    }

    const conn = this.peer.connect(this.hostPeerId, { reliable: true });
    this.conn = conn;

    if (typeof window !== 'undefined') {
      this.openTimeoutTimer = window.setTimeout(() => {
        if (this.closed || this.conn !== conn || conn.open) return;
        this.scheduleRetryOrFail('connection-timeout');
      }, CLIENT_OPEN_TIMEOUT_MS);
    }

    conn.on('open', () => {
      if (this.closed || this.conn !== conn) return;
      this.clearTimers();
      this.retryCount = 0;
      this.openedOnce = true;
      this.setStatus('open');
    });

    conn.on('data', (data) => {
      if (this.conn !== conn) return;
      for (const handler of this.messageHandlers) {
        handler(data);
      }
    });

    conn.on('close', () => {
      if (this.closed || this.conn !== conn) return;
      this.conn = null;
      if (this.openedOnce) {
        this.setStatus('connecting');
        this.scheduleRetryOrFail('connection-closed');
      }
    });

    conn.on('error', (err) => {
      if (this.closed || this.conn !== conn) return;
      if (this.openedOnce) {
        this.setStatus('connecting');
      }
      this.scheduleRetryOrFail(err.message || 'webrtc');
    });
  }

  private scheduleRetryOrFail(reason: string): void {
    if (this.closed) return;
    this.clearOpenTimer();
    if (this.retryTimer !== null) return;

    const delays = this.openedOnce
      ? CLIENT_MIDGAME_RETRY_DELAYS_MS
      : CLIENT_INITIAL_RETRY_DELAYS_MS;
    const delay = delays[this.retryCount];
    if (delay === undefined || typeof window === 'undefined') {
      this.clearTimers();
      this.setStatus('error', reason);
      return;
    }

    this.retryCount++;
    this.retryTimer = window.setTimeout(() => {
      this.retryTimer = null;
      this.connectToHost();
    }, delay);
  }

  reconnect(): void {
    if (this.closed) return;
    this.clearTimers();
    this.retryCount = 0;
    this.setStatus('connecting');
    this.recreateClientPeer();
  }

  private setStatus(status: TransportStatus, detail?: string): void {
    this.status = status;
    this.lastDetail = detail;
    for (const handler of this.statusHandlers) {
      handler(status, detail);
    }
  }

  send(message: unknown): void {
    if (this.conn?.open) {
      this.conn.send(message);
    }
  }

  onMessage(handler: (raw: unknown) => void): Unsubscribe {
    this.messageHandlers.add(handler);
    return () => this.messageHandlers.delete(handler);
  }

  onStatusChange(handler: (status: TransportStatus, detail?: string) => void): Unsubscribe {
    this.statusHandlers.add(handler);
    handler(this.status, this.lastDetail);
    return () => this.statusHandlers.delete(handler);
  }

  close(): void {
    this.closed = true;
    this.clearTimers();
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', this.onOnline);
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.onVisibilityChange);
    }
    this.conn?.close();
    this.conn = null;
    this.peer.destroy();
    this.setStatus('closed');
  }
}
