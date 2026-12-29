import type { Unsubscribe } from '@/application/ports/map-renderer-port';
import type {
  AuthorityTransportPort,
  ClientTransportPort,
  ConnectionId,
  TransportStatus,
} from '@/application/ports/transport-port';

export interface LoopbackNetwork {
  readonly host: AuthorityTransportPort;
  connectClient(customConnId?: ConnectionId): ClientTransportPort;
}

// In-memory loopback transport: local hot-seat & integration tests run the exact same Authority code.
export function createLoopbackNetwork(): LoopbackNetwork {
  const hostMessageHandlers = new Set<(connId: ConnectionId, raw: unknown) => void>();
  const hostDisconnectHandlers = new Set<(connId: ConnectionId) => void>();
  const clients = new Map<ConnectionId, Set<(raw: unknown) => void>>();
  let connCounter = 0;

  const host: AuthorityTransportPort = {
    onMessage(handler): Unsubscribe {
      hostMessageHandlers.add(handler);
      return () => hostMessageHandlers.delete(handler);
    },
    onDisconnect(handler): Unsubscribe {
      hostDisconnectHandlers.add(handler);
      return () => hostDisconnectHandlers.delete(handler);
    },
    send(connId, message): void {
      const handlers = clients.get(connId);
      if (!handlers) return;
      const cloned = structuredClone(message);
      for (const handler of handlers) {
        handler(cloned);
      }
    },
    broadcast(message): void {
      for (const connId of clients.keys()) {
        host.send(connId, message);
      }
    },
    close(): void {
      clients.clear();
      hostMessageHandlers.clear();
      hostDisconnectHandlers.clear();
    },
  };

  return {
    host,
    connectClient(customConnId?: ConnectionId): ClientTransportPort {
      connCounter++;
      const connId = customConnId ?? `local_conn_${connCounter}`;
      const messageHandlers = new Set<(raw: unknown) => void>();
      const statusHandlers = new Set<(status: TransportStatus, detail?: string) => void>();
      clients.set(connId, messageHandlers);
      let closed = false;

      return {
        send(message): void {
          if (closed) return;
          const cloned = structuredClone(message);
          for (const handler of hostMessageHandlers) {
            handler(connId, cloned);
          }
        },
        onMessage(handler): Unsubscribe {
          messageHandlers.add(handler);
          return () => messageHandlers.delete(handler);
        },
        onStatusChange(handler): Unsubscribe {
          statusHandlers.add(handler);
          handler(closed ? 'closed' : 'open');
          return () => statusHandlers.delete(handler);
        },
        close(): void {
          if (closed) return;
          closed = true;
          clients.delete(connId);
          for (const handler of statusHandlers) {
            handler('closed');
          }
          for (const handler of hostDisconnectHandlers) {
            handler(connId);
          }
        },
      };
    },
  };
}

