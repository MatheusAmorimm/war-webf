import { describe, expect, it } from 'vitest';
import {
  GameAuthority,
  getAutosaveStorageKey,
  isResumableAuthoritySnapshot,
  SAVED_HOST_ROOM_TTL_MS,
  type AuthoritySnapshot,
} from '@/application/session/authority';
import { ClientSession } from '@/application/session/client-session';
import { CLASSIC_BOARD_INDEX } from '@/domain/board/classic-board';
import { getAvailableForTerritory, getOwnedTerritories } from '@/domain/rules/reinforcement';
import { FakeClock } from '@/infrastructure/clock/system-clock';
import { createLoopbackNetwork } from '@/infrastructure/net/loopback-transport';
import { SeededRng } from '@/infrastructure/rng/seeded-rng';
import { MemoryStorage } from '@/infrastructure/storage/memory-storage';

function createSetup(seed = 42, disconnectGraceSec = 60) {
  const network = createLoopbackNetwork();
  const clock = new FakeClock();
  const storage = new MemoryStorage();
  const hostStorage = new MemoryStorage();
  const guestStorage = new MemoryStorage();
  const authority = new GameAuthority({
    roomCode: 'ABC123',
    transport: network.host,
    rng: new SeededRng(seed),
    clock,
    storage,
    disconnectGraceSec,
    botDelayMs: 100,
  });

  const host = new ClientSession({
    roomCode: 'ABC123',
    playerName: 'Ana',
    preferredColor: 'blue',
    transport: network.connectClient('conn_host'),
    clock,
    storage: hostStorage,
    rng: new SeededRng(100),
  });

  const guest = new ClientSession({
    roomCode: 'ABC123',
    playerName: 'Beto',
    preferredColor: 'blue', // Duplicate color -> server auto-assigns another color.
    transport: network.connectClient('conn_guest'),
    clock,
    storage: guestStorage,
    rng: new SeededRng(200),
  });

  return { network, clock, storage, hostStorage, guestStorage, authority, host, guest };
}

describe('GameAuthority & ClientSession integration (M2)', () => {
  it('handles lobby setup, resolves duplicate colors, starts game, and enforces SEC-01 turn ownership', () => {
    const { authority, host, guest } = createSetup();
    const lobby = authority.getPublicLobby();
    expect(lobby.seats).toHaveLength(2);
    expect(lobby.seats[0]?.isHost).toBe(true);
    expect(lobby.seats[0]?.color).not.toBe(lobby.seats[1]?.color);

    // Host configures rules before starting.
    host.updateRules({ victoryMode: 'domination' });
    expect(authority.getPublicLobby().rules.victoryMode).toBe('domination');

    host.startGame();
    const state = authority.getGameState();
    expect(state).not.toBeNull();
    expect(host.getSnapshot().view?.rules.fortifyMode).toBe('adjacentOnce');
    expect(host.getSnapshot().view?.rules.victoryMode).toBe('domination');
    expect(guest.getSnapshot().view?.version).toBe(0);

    // Active player vs. non-active player
    const activeId = state!.players[state!.currentPlayerIndex]!.id;
    const isHostActive = host.getSnapshot().seatId === activeId;
    const activeClient = isHostActive ? host : guest;
    const otherClient = isHostActive ? guest : host;
    const activeOwned =
      getOwnedTerritories(activeId, state!.territories, CLASSIC_BOARD_INDEX).find(
        (tid) =>
          getAvailableForTerritory(
            state!.reinforcements,
            CLASSIC_BOARD_INDEX.territoriesById[tid].continent
          ) > 0
      )!;

    // SEC-01: Non-active client trying to place armies is rejected.
    otherClient.sendCommand({ type: 'PlaceArmies', territoryId: activeOwned, amount: 1 });
    expect(otherClient.getSnapshot().lastError?.code).toBe('NOT_YOUR_TURN');

    // Active client places armies; idempotent duplicate seq does not double-apply.
    activeClient.sendCommand({ type: 'PlaceArmies', territoryId: activeOwned, amount: 1 });
    expect(authority.getGameState()?.version).toBe(1);

    // Chat rate limiting works.
    host.sendChat('Boa sorte!');
    host.sendChat('Spam imediato');
    expect(host.getSnapshot().chat).toHaveLength(1);
    expect(guest.getSnapshot().chat[0]?.text).toBe('Boa sorte!');
  });

  it('RN-72 / BUG-03: reconnects client with same sessionToken and restores authority from autosave', () => {
    const { network, clock, storage, hostStorage, guestStorage, authority, host, guest } =
      createSetup(11);
    host.startGame();
    const originalHostSeat = host.getSnapshot().seatId;
    const originalGuestSeat = guest.getSnapshot().seatId;

    // Guest drops connection and reconnects with a brand new connectionId.
    guest.dispose();
    const guestReconnected = new ClientSession({
      roomCode: 'ABC123',
      playerName: 'Beto',
      preferredColor: 'red',
      transport: network.connectClient('conn_guest_reconnected'),
      clock,
      storage: guestStorage,
      rng: new SeededRng(999),
    });
    expect(guestReconnected.getSnapshot().seatId).toBe(originalGuestSeat);
    expect(guestReconnected.getSnapshot().view?.version).toBe(0);

    // Restore authority from persisted autosave snapshot (simulating host reload).
    const rawSaved = storage.getItem(getAutosaveStorageKey('ABC123'));
    expect(rawSaved).not.toBeNull();
    authority.dispose();

    const network2 = createLoopbackNetwork();
    const restored = GameAuthority.restore(
      {
        roomCode: 'ABC123',
        transport: network2.host,
        rng: new SeededRng(11),
        clock,
        storage,
        botDelayMs: 100,
      },
      JSON.parse(rawSaved!) as AuthoritySnapshot
    );

    const hostReloaded = new ClientSession({
      roomCode: 'ABC123',
      playerName: 'Ana',
      preferredColor: 'blue',
      transport: network2.connectClient('conn_host_new'),
      clock,
      storage: hostStorage,
      rng: new SeededRng(888),
    });

    expect(hostReloaded.getSnapshot().seatId).toBe(originalHostSeat);
    expect(hostReloaded.getSnapshot().view?.version).toBe(0);
    restored.dispose();
  });

  it('supports updating player name in lobby, on reconnect, and 2-stage confirmation -> empire selection', () => {
    const { network, clock, guestStorage, authority, host, guest } = createSetup(77);

    // Update name in lobby before starting.
    guest.updateName('Marechal Beto');
    expect(authority.getPublicLobby().seats[1]?.name).toBe('Marechal Beto');
    expect(host.getSnapshot().lobby?.seats[1]?.name).toBe('Marechal Beto');

    // Reconnecting in lobby with a new name updates the seat name too.
    guest.dispose();
    const guestBack = new ClientSession({
      roomCode: 'ABC123',
      playerName: 'Gen Beto',
      preferredColor: 'red',
      transport: network.connectClient('conn_guest_2'),
      clock,
      storage: guestStorage,
      rng: new SeededRng(333),
    });
    expect(authority.getPublicLobby().seats[1]?.name).toBe('Gen Beto');

    // Cannot advance to empireSelect until all humans confirm.
    host.openEmpireSelect();
    expect(authority.getPublicLobby().stage).toBe('gathering');
    expect(host.getSnapshot().lastError?.code).toBe('PLAYERS_NOT_READY');

    // Both confirm in gathering -> host opens empireSelect (resets ready flags).
    host.setReady(true);
    guestBack.setReady(true);
    host.openEmpireSelect();
    expect(authority.getPublicLobby().stage).toBe('empireSelect');
    expect(authority.getPublicLobby().seats.every((s) => !s.ready)).toBe(true);

    // Add a bot (takes orange or first available color), then human claims that color -> bot auto-swaps!
    host.backToGathering();
    host.addBot('normal');
    host.setReady(true);
    guestBack.setReady(true);
    host.openEmpireSelect();
    const botBefore = authority.getPublicLobby().seats.find((s) => s.kind === 'bot')!;
    const hostColorBefore = authority.getPublicLobby().seats[0]!.color;
    host.selectColor(botBefore.color);
    expect(authority.getPublicLobby().seats[0]?.color).toBe(botBefore.color);
    expect(authority.getPublicLobby().seats.find((s) => s.kind === 'bot')?.color).toBe(hostColorBefore);

    // Human cannot steal another human's chosen empire.
    const hostColorNow = authority.getPublicLobby().seats[0]!.color;
    guestBack.selectColor(hostColorNow);
    expect(guestBack.getSnapshot().lastError?.code).toBe('COLOR_TAKEN');

    // Confirm empires and start.
    host.setReady(true);
    guestBack.setReady(true);
    host.startGame();
    expect(authority.getGameState()).not.toBeNull();
  });

  it('RN-70 / BUG-02: disconnected player turn is played automatically by caretaker bot after grace period', () => {
    const { clock, authority, host, guest } = createSetup(5, 30);
    host.startGame();

    const state = authority.getGameState()!;
    const activeId = state.players[state.currentPlayerIndex]!.id;
    const activeClient = host.getSnapshot().seatId === activeId ? host : guest;

    // Active player disconnects during their own turn.
    activeClient.dispose();
    expect(authority.getGameState()?.version).toBe(0);

    // Advance clock past grace period (30s) so caretaker places armies and ends round 1 turn.
    clock.advanceBy(30_000);
    expect(authority.getGameState()?.version).toBeGreaterThanOrEqual(1);
    clock.advanceBy(30_000);
    expect(authority.getGameState()?.currentPlayerIndex).not.toBe(state.currentPlayerIndex);
  });

  it('RN-72 fallback: allows recovering a disconnected seat by exact name with a new token, while protecting active seats', () => {
    const { network, clock, authority, host, guest } = createSetup(23);
    host.startGame();
    const originalGuestSeat = guest.getSnapshot().seatId;

    // Attempting to hijack Ana's actively connected seat with a new token must be rejected.
    const hijackAttempt = new ClientSession({
      roomCode: 'ABC123',
      playerName: 'Ana',
      preferredColor: 'green',
      transport: network.connectClient('conn_hijack'),
      clock,
      storage: new MemoryStorage(),
      rng: new SeededRng(404),
    });
    expect(hijackAttempt.getSnapshot().seatId).toBeNull();
    expect(hijackAttempt.getSnapshot().lastError?.code).toBe('GAME_ALREADY_STARTED');
    hijackAttempt.dispose();

    // Guest drops and loses localStorage (new device / incognito -> fresh MemoryStorage).
    guest.dispose();
    const guestNewDevice = new ClientSession({
      roomCode: 'ABC123',
      playerName: 'beto', // case-insensitive exact match
      preferredColor: 'orange',
      transport: network.connectClient('conn_guest_new_device'),
      clock,
      storage: new MemoryStorage(),
      rng: new SeededRng(505),
    });

    expect(guestNewDevice.getSnapshot().seatId).toBe(originalGuestSeat);
    expect(guestNewDevice.getSnapshot().view?.version).toBe(0);
    expect(authority.getPublicLobby().seats[1]?.connected).toBe(true);
    guestNewDevice.dispose();
  });

  it('ClientSession heartbeat watchdog triggers transport.reconnect() after 15s of silence', () => {
    const clock = new FakeClock();
    let reconnectCalls = 0;
    let statusCb: ((status: 'connecting' | 'open' | 'closed' | 'error') => void) | null = null;
    const mockTransport = {
      send: () => undefined,
      onMessage: () => () => undefined,
      onStatusChange: (cb: (status: 'connecting' | 'open' | 'closed' | 'error') => void) => {
        statusCb = cb;
        cb('open');
        return () => undefined;
      },
      reconnect: () => {
        reconnectCalls++;
      },
      close: () => undefined,
    };

    const session = new ClientSession({
      roomCode: 'ABC123',
      playerName: 'Ana',
      preferredColor: 'blue',
      transport: mockTransport,
      clock,
      storage: new MemoryStorage(),
      rng: new SeededRng(77),
    });
    expect(statusCb).not.toBeNull();

    // Advance 3 x 5s heartbeat intervals without any incoming server message/pong.
    clock.advanceBy(5_000);
    clock.advanceBy(5_000);
    expect(reconnectCalls).toBe(0);
    clock.advanceBy(5_000);
    expect(reconnectCalls).toBe(1);
    expect(session.getSnapshot().status).toBe('connecting');
    session.dispose();
  });

  it('RN-57 / SEC-01: allows non-active guest to surrender online and ends 2-player match immediately', () => {
    const { authority, host, guest, storage } = createSetup(31);
    host.startGame();

    const state = authority.getGameState()!;
    const activeId = state.players[state.currentPlayerIndex]!.id;
    const isHostActive = host.getSnapshot().seatId === activeId;
    const nonActive = isHostActive ? guest : host;
    const active = isHostActive ? host : guest;

    nonActive.sendCommand({ type: 'Surrender' });

    const finalState = authority.getGameState()!;
    expect(finalState.phase).toBe('gameOver');
    expect(finalState.winner).toEqual({
      playerId: active.getSnapshot().seatId,
      reason: 'lastStanding',
    });
    expect(host.getSnapshot().view?.players.some((p) => p.surrendered)).toBe(true);
    expect(guest.getSnapshot().view?.phase).toBe('gameOver');
    // Finished match must be purged from autosave so no stale resume banner appears.
    expect(storage.getItem(getAutosaveStorageKey('ABC123'))).toBeNull();
  });

  it('purges autosave when host surrenders mid-game and rejects expired snapshots', () => {
    const { network, clock, storage, authority, host, guest } = createSetup(45);
    const third = new ClientSession({
      roomCode: 'ABC123',
      playerName: 'Caio',
      preferredColor: 'green',
      transport: network.connectClient('conn_third'),
      clock,
      storage: new MemoryStorage(),
      rng: new SeededRng(301),
    });

    host.startGame();
    const savedRaw = storage.getItem(getAutosaveStorageKey('ABC123'));
    expect(savedRaw).not.toBeNull();
    const savedSnap = JSON.parse(savedRaw!) as AuthoritySnapshot;
    expect(isResumableAuthoritySnapshot(savedSnap, clock.now())).toBe(true);
    expect(
      isResumableAuthoritySnapshot(savedSnap, clock.now() + SAVED_HOST_ROOM_TTL_MS + 1)
    ).toBe(false);

    // Host surrenders mid-game while the match continues for guest and third.
    host.sendCommand({ type: 'Surrender' });
    expect(authority.getGameState()?.phase).not.toBe('gameOver');
    expect(storage.getItem(getAutosaveStorageKey('ABC123'))).toBeNull();
    expect(isResumableAuthoritySnapshot(authority.exportSnapshot(), clock.now())).toBe(false);

    guest.dispose();
    third.dispose();
    host.dispose();
    authority.dispose();
  });

  it('RN-57 / RN-52 / RN-80: keeps reassigned objectives secret per viewer after mid-game surrender', () => {
    const { network, clock, authority, host, guest } = createSetup(41);
    const third = new ClientSession({
      roomCode: 'ABC123',
      playerName: 'Caio',
      preferredColor: 'green',
      transport: network.connectClient('conn_third'),
      clock,
      storage: new MemoryStorage(),
      rng: new SeededRng(300),
    });

    host.startGame();
    // Guest surrenders out of turn in a 3-player game.
    guest.sendCommand({ type: 'Surrender' });

    const state = authority.getGameState()!;
    expect(state.phase).not.toBe('gameOver');
    expect(new Set(state.players.map((p) => p.objective?.id)).size).toBe(3);

    // RN-80: Host cannot see Caio's objective and Caio cannot see Host's objective.
    const hostView = host.getSnapshot().view!;
    const thirdView = third.getSnapshot().view!;
    const hostId = host.getSnapshot().seatId!;
    const thirdId = third.getSnapshot().seatId!;
    expect(hostView.players.find((p) => p.id === thirdId)?.objective).toBeNull();
    expect(thirdView.players.find((p) => p.id === hostId)?.objective).toBeNull();
    expect(hostView.players.find((p) => p.id === hostId)?.objective).not.toBeNull();
    third.dispose();
  });

  it('resets per-seat seq counter on reconnect so fresh ClientSession commands are not silently dropped', () => {
    const { network, clock, guestStorage, authority, host, guest } = createSetup(99);
    host.startGame();

    const state0 = authority.getGameState()!;
    const activeId = state0.players[state0.currentPlayerIndex]!.id;
    const isGuestActive = guest.getSnapshot().seatId === activeId;
    const activeClient = isGuestActive ? guest : host;
    const activeStorage = isGuestActive ? guestStorage : new MemoryStorage();
    const activeName = isGuestActive ? 'Beto' : 'Ana';
    const activeColor = isGuestActive ? 'red' : 'blue';

    const getOwnedReinforceTarget = () => {
      const s = authority.getGameState()!;
      return getOwnedTerritories(activeId, s.territories, CLASSIC_BOARD_INDEX).find(
        (tid) =>
          getAvailableForTerritory(
            s.reinforcements,
            CLASSIC_BOARD_INDEX.territoriesById[tid].continent
          ) > 0
      )!;
    };

    // Execute 3 commands so host tracks lastSeqBySeat === 3.
    activeClient.sendCommand({ type: 'PlaceArmies', territoryId: getOwnedReinforceTarget(), amount: 1 });
    activeClient.sendCommand({ type: 'PlaceArmies', territoryId: getOwnedReinforceTarget(), amount: 1 });
    activeClient.sendCommand({ type: 'PlaceArmies', territoryId: getOwnedReinforceTarget(), amount: 1 });
    const versionBeforeDrop = authority.getGameState()!.version;
    expect(versionBeforeDrop).toBe(3);

    // Simulate reload / Hub reconnect: new ClientSession starts at seq = 0 and sends seq = 1.
    activeClient.dispose();
    const reconnected = new ClientSession({
      roomCode: 'ABC123',
      playerName: activeName,
      preferredColor: activeColor,
      transport: network.connectClient('conn_active_reconnected'),
      clock,
      storage: activeStorage,
      rng: new SeededRng(555),
    });
    expect(reconnected.getSnapshot().seatId).toBe(activeId);

    reconnected.sendCommand({ type: 'PlaceArmies', territoryId: getOwnedReinforceTarget(), amount: 1 });
    expect(authority.getGameState()!.version).toBe(versionBeforeDrop + 1);
    reconnected.dispose();
  });

  it('executes commands immediately after in-place requestReconnect()', () => {
    const clock = new FakeClock();
    const network = createLoopbackNetwork();
    const hostStorage = new MemoryStorage();
    const guestStorage = new MemoryStorage();
    const authority = new GameAuthority({
      roomCode: 'REC123',
      transport: network.host,
      rng: new SeededRng(101),
      clock,
      storage: new MemoryStorage(),
      botDelayMs: 100,
    });

    const host = new ClientSession({
      roomCode: 'REC123',
      playerName: 'Ana',
      preferredColor: 'blue',
      transport: network.connectClient('conn_rec_host'),
      clock,
      storage: hostStorage,
      rng: new SeededRng(102),
    });

    let statusCb: ((status: 'connecting' | 'open' | 'closed' | 'error') => void) | null = null;
    const innerGuestTransport = network.connectClient('conn_rec_guest');
    const reconnectableTransport = {
      send: (msg: unknown) => innerGuestTransport.send(msg),
      onMessage: (cb: (raw: unknown) => void) => innerGuestTransport.onMessage(cb),
      onStatusChange: (cb: (status: 'connecting' | 'open' | 'closed' | 'error') => void) => {
        statusCb = cb;
        return innerGuestTransport.onStatusChange(cb);
      },
      reconnect: () => {
        statusCb?.('connecting');
        statusCb?.('open');
      },
      close: () => innerGuestTransport.close(),
    };

    const guest = new ClientSession({
      roomCode: 'REC123',
      playerName: 'Beto',
      preferredColor: 'red',
      transport: reconnectableTransport,
      clock,
      storage: guestStorage,
      rng: new SeededRng(103),
    });

    host.startGame();
    const state = authority.getGameState()!;
    const activeId = state.players[state.currentPlayerIndex]!.id;
    if (guest.getSnapshot().seatId === activeId) {
      guest.requestReconnect();
      expect(guest.getSnapshot().status).toBe('open');
      const target = getOwnedTerritories(activeId, state.territories, CLASSIC_BOARD_INDEX).find(
        (tid) =>
          getAvailableForTerritory(
            state.reinforcements,
            CLASSIC_BOARD_INDEX.territoriesById[tid].continent
          ) > 0
      )!;
      guest.sendCommand({ type: 'PlaceArmies', territoryId: target, amount: 1 });
      expect(authority.getGameState()!.version).toBe(1);
    } else {
      guest.requestReconnect();
      expect(guest.getSnapshot().status).toBe('open');
      expect(guest.getSnapshot().seatId).not.toBeNull();
    }

    guest.dispose();
    host.dispose();
    authority.dispose();
  });
});

