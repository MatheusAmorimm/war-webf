import Peer, { type DataConnection } from 'peerjs';
import type { Unsubscribe } from '@/application/ports/map-renderer-port';
import type {
  AuthorityTransportPort,
  ClientTransportPort,
  ConnectionId,
  TransportStatus,
} from '@/application/ports/transport-port';
import { DEFAULT_STUN_SERVERS } from './ice-config';

export function buildHostPeerId(roomCode: string): string {
  return `war-tatico-${roomCode.toUpperCase()}`;
}

export class PeerJsHostTransport implements AuthorityTransportPort {
  private readonly peer: Peer;
  private readonly connections = new Map<ConnectionId, DataConnection>();
  private readonly messageHandlers = new Set<(connId: ConnectionId, raw: unknown) => void>();
  private readonly disconnectHandlers = new Set<(connId: ConnectionId) => void>();
  readonly ready: Promise<string>;

  constructor(roomCode: string, iceServers: readonly RTCIceServer[] = DEFAULT_STUN_SERVERS) {
    this.peer = new Peer(buildHostPeerId(roomCode), {
      config: { iceServers: [...iceServers] },
    });

    this.ready = new Promise((resolve, reject) => {
      this.peer.once('open', (id) => resolve(id));
      this.peer.once('error', (err) => reject(err));
    });

    this.peer.on('connection', (conn) => this.attachConnection(conn));
  }

  private attachConnection(conn: DataConnection): void {
    const connId = conn.peer;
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
    for (const conn of this.connections.values()) {
      conn.close();
    }
    this.connections.clear();
    this.peer.destroy();
  }
}

export class PeerJsClientTransport implements ClientTransportPort {
  private readonly peer: Peer;
  private conn: DataConnection | null = null;
  private status: TransportStatus = 'connecting';
  private lastDetail: string | undefined;
  private readonly messageHandlers = new Set<(raw: unknown) => void>();
  private readonly statusHandlers = new Set<(status: TransportStatus, detail?: string) => void>();

  constructor(roomCode: string, iceServers: readonly RTCIceServer[] = DEFAULT_STUN_SERVERS) {
    this.peer = new Peer({
      config: { iceServers: [...iceServers] },
    });

    this.peer.on('open', () => {
      const conn = this.peer.connect(buildHostPeerId(roomCode), { reliable: true });
      this.conn = conn;
      conn.on('open', () => this.setStatus('open'));
      conn.on('data', (data) => {
        for (const handler of this.messageHandlers) {
          handler(data);
        }
      });
      conn.on('close', () => this.setStatus('closed'));
      conn.on('error', (err) => this.setStatus('error', err.message));
    });

    this.peer.on('error', (err) => {
      this.setStatus('error', err.type);
    });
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
    this.conn?.close();
    this.conn = null;
    this.peer.destroy();
    this.setStatus('closed');
  }
}

