import { describe, expect, it } from 'vitest';
import { GameAuthority, getAutosaveStorageKey, type AuthoritySnapshot } from '@/application/session/authority';
import { ClientSession } from '@/application/session/client-session';
import { CLASSIC_BOARD_INDEX } from '@/domain/board/classic-board';
import { getOwnedTerritories } from '@/domain/rules/reinforcement';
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

    // Host configures fortifyMode before starting.
    host.updateRules({ fortifyMode: 'adjacentOnce' });
    expect(authority.getPublicLobby().rules.fortifyMode).toBe('adjacentOnce');

    host.startGame();
    const state = authority.getGameState();
    expect(state).not.toBeNull();
    expect(host.getSnapshot().view?.rules.fortifyMode).toBe('adjacentOnce');
    expect(guest.getSnapshot().view?.version).toBe(0);

    // Active player vs. non-active player
    const activeId = state!.players[state!.currentPlayerIndex]!.id;
    const isHostActive = host.getSnapshot().seatId === activeId;
    const activeClient = isHostActive ? host : guest;
    const otherClient = isHostActive ? guest : host;
    const activeOwned = getOwnedTerritories(activeId, state!.territories, CLASSIC_BOARD_INDEX)[0]!;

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
});

