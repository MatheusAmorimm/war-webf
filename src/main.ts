import './presentation/styles/main.css';
import {
  GameAuthority,
  getAutosaveStorageKey,
  type AuthoritySnapshot,
} from '@/application/session/authority';
import { ClientSession } from '@/application/session/client-session';
import { createSupabaseAccountAdapter } from '@/infrastructure/account/supabase-account-adapter';
import { WebAudioAdapter } from '@/infrastructure/audio/web-audio';
import { SystemClock } from '@/infrastructure/clock/system-clock';
import { createHybridHostTransport } from '@/infrastructure/net/hybrid-host-transport';
import { fetchIceServers } from '@/infrastructure/net/ice-config';
import { createLoopbackNetwork } from '@/infrastructure/net/loopback-transport';
import { BrowserUpdateGuard } from '@/infrastructure/net/update-guard';
import { BrowserPwaInstallAdapter } from '@/infrastructure/pwa/pwa-install';
import { CryptoRng } from '@/infrastructure/rng/crypto-rng';
import { BrowserStorage } from '@/infrastructure/storage/browser-storage';
import { AppController, type ActiveRoomHandle } from '@/presentation/app/app-controller';
import { Map2DRenderer } from '@/presentation/map2d/map2d-renderer';
import type { PlayerId } from '@/domain/model/ids';

const LAST_HOST_ROOM_KEY = 'war:last-host-room';

function detectWebGL2(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return Boolean(window.WebGL2RenderingContext && canvas.getContext('webgl2'));
  } catch {
    return false;
  }
}

function bootstrap(): void {
  const root = document.getElementById('app');
  if (!root) return;

  const clock = new SystemClock();
  const storage = new BrowserStorage();
  const rng = new CryptoRng();
  const audio = new WebAudioAdapter();
  const account = createSupabaseAccountAdapter(storage);
  const updateGuard = new BrowserUpdateGuard();
  const pwa = new BrowserPwaInstallAdapter();

  const controller = new AppController(root, {
    account,
    audio,
    storage,
    updateGuard,
    pwa,
    detectWebGL2,
    findSavedRoomCode(): string | null {
      const code = storage.getItem(LAST_HOST_ROOM_KEY);
      if (!code) return null;
      const saved = storage.getItem(getAutosaveStorageKey(code));
      if (!saved) return null;
      try {
        const parsed = JSON.parse(saved) as AuthoritySnapshot;
        return parsed.gameState ? code : null;
      } catch {
        return null;
      }
    },
    async createMapRenderer(mode) {
      if (mode === '3d') {
        const { Map3DRenderer } = await import('@/presentation/map3d/map3d-renderer');
        return new Map3DRenderer();
      }
      // Statically bundled so the 2D fallback never fails with stale-chunk errors after a deploy.
      return new Map2DRenderer();
    },
    async createOnlineHostRoom({ roomCode, playerName, color, rules }): Promise<ActiveRoomHandle> {
      const [{ PeerJsHostTransport }, ice] = await Promise.all([
        import('@/infrastructure/net/peerjs-transport'),
        fetchIceServers(),
      ]);
      const remoteHost = new PeerJsHostTransport(roomCode, ice.iceServers);
      await remoteHost.ready;
      const hybrid = createHybridHostTransport(remoteHost);

      const authority = new GameAuthority({
        roomCode,
        transport: hybrid.authorityTransport,
        rng,
        clock,
        storage,
        initialRules: rules,
      });

      const primarySession = new ClientSession({
        roomCode,
        playerName,
        preferredColor: color,
        transport: hybrid.localClientTransport,
        clock,
        storage,
        rng,
      });

      storage.setItem(LAST_HOST_ROOM_KEY, roomCode);

      return {
        mode: 'online-host',
        roomCode,
        primarySession,
        getSessionForSeat: () => primarySession,
        dispose(): void {
          primarySession.dispose();
          authority.dispose();
          hybrid.authorityTransport.close();
        },
      };
    },
    async resumeOnlineHostRoom(roomCode): Promise<ActiveRoomHandle | null> {
      const raw = storage.getItem(getAutosaveStorageKey(roomCode));
      if (!raw) return null;
      const snapshot = JSON.parse(raw) as AuthoritySnapshot;
      const hostSeat = snapshot.lobby.seats.find((s) => s.isHost);
      if (!hostSeat) return null;

      const [{ PeerJsHostTransport }, ice] = await Promise.all([
        import('@/infrastructure/net/peerjs-transport'),
        fetchIceServers(),
      ]);
      const remoteHost = new PeerJsHostTransport(roomCode, ice.iceServers);
      await remoteHost.ready;
      const hybrid = createHybridHostTransport(remoteHost);

      const authority = GameAuthority.restore(
        {
          roomCode,
          transport: hybrid.authorityTransport,
          rng,
          clock,
          storage,
        },
        snapshot
      );

      const primarySession = new ClientSession({
        roomCode,
        playerName: hostSeat.name,
        preferredColor: hostSeat.color,
        transport: hybrid.localClientTransport,
        clock,
        storage,
        rng,
      });

      return {
        mode: 'online-host',
        roomCode,
        primarySession,
        getSessionForSeat: () => primarySession,
        dispose(): void {
          primarySession.dispose();
          authority.dispose();
          hybrid.authorityTransport.close();
        },
      };
    },
    async joinOnlineRoom({ roomCode, playerName, color, spectate }): Promise<ActiveRoomHandle> {
      const [{ PeerJsClientTransport }, ice] = await Promise.all([
        import('@/infrastructure/net/peerjs-transport'),
        fetchIceServers(),
      ]);
      const transport = new PeerJsClientTransport(roomCode, ice.iceServers);
      const primarySession = new ClientSession({
        roomCode,
        playerName,
        preferredColor: color,
        transport,
        clock,
        storage,
        rng,
        ...(spectate ? { spectate: true } : {}),
      });

      return {
        mode: spectate ? 'online-spectator' : 'online-guest',
        roomCode,
        primarySession,
        getSessionForSeat: () => primarySession,
        dispose(): void {
          primarySession.dispose();
        },
      };
    },
    createLocalRoom({ players, rules }): ActiveRoomHandle {
      const roomCode = 'LOCAL1';
      const network = createLoopbackNetwork();
      const authority = new GameAuthority({
        roomCode,
        transport: network.host,
        rng,
        clock,
        initialRules: rules,
        botDelayMs: 420,
      });

      const humanSessions = new Map<PlayerId, ClientSession>();
      let primarySession: ClientSession | null = null;

      for (const player of players) {
        if (player.kind === 'human') {
          const perPlayerStorage = {
            getItem: () => null,
            setItem: () => undefined,
            removeItem: () => undefined,
          };
          const session = new ClientSession({
            roomCode,
            playerName: player.name,
            preferredColor: player.color,
            transport: network.connectClient(),
            clock,
            storage: perPlayerStorage,
            rng,
          });
          const seatId = session.getSnapshot().seatId;
          if (seatId) {
            humanSessions.set(seatId, session);
          }
          if (!primarySession) {
            primarySession = session;
          }
        } else if (primarySession) {
          primarySession.addBot(player.botDifficulty);
        }
      }

      if (!primarySession) {
        throw new Error('Adicione pelo menos 1 jogador humano para jogar localmente.');
      }

      // If bots were listed before the first human, add them now.
      const firstHumanIdx = players.findIndex((p) => p.kind === 'human');
      for (let i = 0; i < firstHumanIdx; i++) {
        const bot = players[i];
        if (bot?.kind === 'bot') {
          primarySession.addBot(bot.botDifficulty);
        }
      }

      primarySession.startGame();
      const fallbackSession = primarySession;

      return {
        mode: 'local',
        roomCode: null,
        primarySession,
        getSessionForSeat: (seatId) => humanSessions.get(seatId) ?? fallbackSession,
        dispose(): void {
          for (const session of humanSessions.values()) {
            session.dispose();
          }
          authority.dispose();
          network.host.close();
        },
      };
    },
  });

  controller.start();

  // Warm dynamic chunks during idle time so live Vercel deploys never break an active session.
  const warmupChunks = () => {
    void import('@/infrastructure/net/peerjs-transport').catch(() => undefined);
    if (detectWebGL2()) {
      void import('@/presentation/map3d/map3d-renderer').catch(() => undefined);
    }
  };
  const winWithIdle = window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
  };
  if (typeof winWithIdle.requestIdleCallback === 'function') {
    winWithIdle.requestIdleCallback(warmupChunks, { timeout: 3000 });
  } else {
    window.setTimeout(warmupChunks, 1500);
  }
}

bootstrap();
