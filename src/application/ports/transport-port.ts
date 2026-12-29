import type { Unsubscribe } from './map-renderer-port';

export type ConnectionId = string;
export type TransportStatus = 'connecting' | 'open' | 'closed' | 'error';

export interface AuthorityTransportPort {
  onMessage(handler: (connId: ConnectionId, raw: unknown) => void): Unsubscribe;
  onDisconnect(handler: (connId: ConnectionId) => void): Unsubscribe;
  send(connId: ConnectionId, message: unknown): void;
  broadcast(message: unknown): void;
  close(): void;
}

export interface ClientTransportPort {
  send(message: unknown): void;
  onMessage(handler: (raw: unknown) => void): Unsubscribe;
  onStatusChange(handler: (status: TransportStatus, detail?: string) => void): Unsubscribe;
  reconnect?(): void;
  close(): void;
}

