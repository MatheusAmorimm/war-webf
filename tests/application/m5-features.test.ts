import { describe, expect, it } from 'vitest';
import { GameAuthority } from '@/application/session/authority';
import { ClientSession } from '@/application/session/client-session';
import { CLASSIC_BOARD_INDEX } from '@/domain/board/classic-board';
import { getAvailableForTerritory, getOwnedTerritories } from '@/domain/rules/reinforcement';
import { FakeClock } from '@/infrastructure/clock/system-clock';
import { createLoopbackNetwork } from '@/infrastructure/net/loopback-transport';
import { SeededRng } from '@/infrastructure/rng/seeded-rng';
import { MemoryStorage } from '@/infrastructure/storage/memory-storage';

describe('M5 features: turn timer (RN-71) & spectator mode', () => {
  it('RN-71: auto-finishes human turn when turnTimeLimitSec expires and sets turnDeadlineAt', () => {
    const network = createLoopbackNetwork();
    const clock = new FakeClock();
    const authority = new GameAuthority({
      roomCode: 'TMR123',
      transport: network.host,
      rng: new SeededRng(33),
      clock,
      initialRules: { turnTimeLimitSec: 60 },
      botDelayMs: 200,
    });

    const host = new ClientSession({
      roomCode: 'TMR123',
      playerName: 'Ana',
      preferredColor: 'blue',
      transport: network.connectClient('h1'),
      clock,
      storage: new MemoryStorage(),
      rng: new SeededRng(1),
    });
    const guest = new ClientSession({
      roomCode: 'TMR123',
      playerName: 'Beto',
      preferredColor: 'red',
      transport: network.connectClient('g1'),
      clock,
      storage: new MemoryStorage(),
      rng: new SeededRng(2),
    });

    host.startGame();
    const initialState = authority.getGameState()!;
    const initialIdx = initialState.currentPlayerIndex;
    expect(host.getSnapshot().view?.turnDeadlineAt).toBe(60_000);
    expect(guest.getSnapshot().view?.turnDeadlineAt).toBe(60_000);

    // Advance just before deadline -> turn must not have changed yet.
    clock.advanceBy(59_000);
    expect(authority.getGameState()?.currentPlayerIndex).toBe(initialIdx);

    // Reach deadline -> caretaker finishes the timed-out turn cleanly.
    clock.advanceBy(1_000);
    expect(authority.getGameState()?.currentPlayerIndex).not.toBe(initialIdx);
    expect(host.getSnapshot().view?.turnDeadlineAt).toBe(120_000);

    host.dispose();
    guest.dispose();
    authority.dispose();
  });

  it('RN-71: keeps turn timer synchronized across host and guest even with 45s clock skew and periodic pong resync', () => {
    const network = createLoopbackNetwork();
    const hostClock = new FakeClock(1_700_000_000_000);
    const guestClock = new FakeClock(1_700_000_045_000); // +45s wall-clock skew on guest device

    const authority = new GameAuthority({
      roomCode: 'SKW123',
      transport: network.host,
      rng: new SeededRng(33),
      clock: hostClock,
      initialRules: { turnTimeLimitSec: 60 },
      botDelayMs: 200,
    });

    const host = new ClientSession({
      roomCode: 'SKW123',
      playerName: 'Ana',
      preferredColor: 'blue',
      transport: network.connectClient('h1'),
      clock: hostClock,
      storage: new MemoryStorage(),
      rng: new SeededRng(1),
    });
    const guest = new ClientSession({
      roomCode: 'SKW123',
      playerName: 'Beto',
      preferredColor: 'red',
      transport: network.connectClient('g1'),
      clock: guestClock,
      storage: new MemoryStorage(),
      rng: new SeededRng(2),
    });

    host.startGame();

    const hostRem0 = (host.getSnapshot().view?.turnDeadlineAt ?? 0) - hostClock.now();
    const guestRem0 = (guest.getSnapshot().view?.turnDeadlineAt ?? 0) - guestClock.now();
    expect(hostRem0).toBe(60_000);
    expect(guestRem0).toBe(60_000);

    // Simulate +2s local drift on guest relative to host, then fire guest heartbeat ping/pong.
    hostClock.advanceBy(30_000);
    guestClock.advanceBy(32_000);

    // Before pong resync, guest drifted to ~28s while host is at 30s.
    expect((guest.getSnapshot().view?.turnDeadlineAt ?? 0) - guestClock.now()).not.toBe(30_000);

    // Advance host by 5s (to +35s) and guest by 3s (to +35s / exact 80s heartbeat tick)
    // so guest's 5s heartbeat ping/pong fires and snaps guest back from 28s to exact 25s!
    hostClock.advanceBy(5_000);
    guestClock.advanceBy(3_000);

    const hostRemAfter = (host.getSnapshot().view?.turnDeadlineAt ?? 0) - hostClock.now();
    const guestRemAfter = (guest.getSnapshot().view?.turnDeadlineAt ?? 0) - guestClock.now();
    expect(hostRemAfter).toBe(25_000);
    expect(guestRemAfter).toBe(25_000);

    host.dispose();
    guest.dispose();
    authority.dispose();
  });

  it('allows spectators to join mid-game with secret-free projections and blocks their commands', () => {
    const network = createLoopbackNetwork();
    const clock = new FakeClock();
    const authority = new GameAuthority({
      roomCode: 'SPC123',
      transport: network.host,
      rng: new SeededRng(55),
      clock,
    });

    const host = new ClientSession({
      roomCode: 'SPC123',
      playerName: 'Ana',
      preferredColor: 'blue',
      transport: network.connectClient('h1'),
      clock,
      storage: new MemoryStorage(),
      rng: new SeededRng(1),
    });
    const guest = new ClientSession({
      roomCode: 'SPC123',
      playerName: 'Beto',
      preferredColor: 'red',
      transport: network.connectClient('g1'),
      clock,
      storage: new MemoryStorage(),
      rng: new SeededRng(2),
    });
    host.startGame();

    // Spectator joins AFTER match started.
    const spectator = new ClientSession({
      roomCode: 'SPC123',
      playerName: 'Visitante',
      preferredColor: 'green',
      transport: network.connectClient('spec1'),
      clock,
      storage: new MemoryStorage(),
      rng: new SeededRng(3),
      spectate: true,
    });

    const specSnap = spectator.getSnapshot();
    expect(specSnap.seatId).toBeNull();
    expect(specSnap.view).not.toBeNull();
    expect(specSnap.view?.players.every((p) => p.hand === null && p.objective === null)).toBe(true);

    // Spectator attempting a command must be rejected and state unchanged.
    const state = authority.getGameState()!;
    const activeId = state.players[state.currentPlayerIndex]!.id;
    const owned = getOwnedTerritories(activeId, state.territories, CLASSIC_BOARD_INDEX);
    const validOwned =
      owned.find(
        (tid) =>
          getAvailableForTerritory(
            state.reinforcements,
            CLASSIC_BOARD_INDEX.territoriesById[tid].continent
          ) > 0
      ) ?? owned[0]!;
    spectator.sendCommand({ type: 'PlaceArmies', territoryId: validOwned, amount: 1 });
    expect(spectator.getSnapshot().lastError?.code).toBe('UNAUTHENTICATED');
    expect(authority.getGameState()?.version).toBe(0);

    // Spectator receives live updates when active player plays.
    const activeClient = host.getSnapshot().seatId === activeId ? host : guest;
    activeClient.sendCommand({ type: 'PlaceArmies', territoryId: validOwned, amount: 1 });
    expect(spectator.getSnapshot().view?.version).toBe(1);

    spectator.dispose();
    host.dispose();
    guest.dispose();
    authority.dispose();
  });
});

