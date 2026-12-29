import type { Unsubscribe } from '@/application/ports/map-renderer-port';
import type {
  AuthorityTransportPort,
  ClientTransportPort,
  ConnectionId,
  TransportStatus,
} from '@/application/ports/transport-port';

export const HOST_LOCAL_CONN_ID: ConnectionId = '__host_local__';

export interface HybridHostTransport {
  readonly authorityTransport: AuthorityTransportPort;
  readonly localClientTransport: ClientTransportPort;
}

// Combines a remote AuthorityTransportPort (e.g. PeerJS) with an in-memory channel for the host's own UI.
export function createHybridHostTransport(
  remoteHost: AuthorityTransportPort
): HybridHostTransport {
  const authorityMsgHandlers = new Set<(connId: ConnectionId, raw: unknown) => void>();
  const authorityDisconnectHandlers = new Set<(connId: ConnectionId) => void>();
  const localMsgHandlers = new Set<(raw: unknown) => void>();
  const localStatusHandlers = new Set<(status: TransportStatus, detail?: string) => void>();
  let localClosed = false;

  const remoteUnsubMsg = remoteHost.onMessage((connId, raw) => {
    for (const handler of authorityMsgHandlers) {
      handler(connId, raw);
    }
  });
  const remoteUnsubDisc = remoteHost.onDisconnect((connId) => {
    for (const handler of authorityDisconnectHandlers) {
      handler(connId);
    }
  });

  const authorityTransport: AuthorityTransportPort = {
    onMessage(handler): Unsubscribe {
      authorityMsgHandlers.add(handler);
      return () => authorityMsgHandlers.delete(handler);
    },
    onDisconnect(handler): Unsubscribe {
      authorityDisconnectHandlers.add(handler);
      return () => authorityDisconnectHandlers.delete(handler);
    },
    send(connId, message): void {
      if (connId === HOST_LOCAL_CONN_ID) {
        if (localClosed) return;
        const cloned = structuredClone(message);
        for (const handler of localMsgHandlers) {
          handler(cloned);
        }
        return;
      }
      remoteHost.send(connId, message);
    },
    broadcast(message): void {
      authorityTransport.send(HOST_LOCAL_CONN_ID, message);
      remoteHost.broadcast(message);
    },
    close(): void {
      remoteUnsubMsg();
      remoteUnsubDisc();
      remoteHost.close();
      authorityMsgHandlers.clear();
      authorityDisconnectHandlers.clear();
    },
  };

  const localClientTransport: ClientTransportPort = {
    send(message): void {
      if (localClosed) return;
      const cloned = structuredClone(message);
      for (const handler of authorityMsgHandlers) {
        handler(HOST_LOCAL_CONN_ID, cloned);
      }
    },
    onMessage(handler): Unsubscribe {
      localMsgHandlers.add(handler);
      return () => localMsgHandlers.delete(handler);
    },
    onStatusChange(handler): Unsubscribe {
      localStatusHandlers.add(handler);
      handler(localClosed ? 'closed' : 'open');
      return () => localStatusHandlers.delete(handler);
    },
    close(): void {
      if (localClosed) return;
      localClosed = true;
      for (const handler of localStatusHandlers) {
        handler('closed');
      }
      for (const handler of authorityDisconnectHandlers) {
        handler(HOST_LOCAL_CONN_ID);
      }
      localMsgHandlers.clear();
      localStatusHandlers.clear();
    },
  };

  return { authorityTransport, localClientTransport };
}

