import { describe, expect, it } from 'vitest';
import { GameAuthority } from '@/application/session/authority';
import { ClientSession } from '@/application/session/client-session';
import { CLASSIC_BOARD_INDEX } from '@/domain/board/classic-board';
import {
  MAX_OPERATOR_ADD_ARMIES,
  applyOperatorCommand,
} from '@/domain/commands/operator-actions';
import { createGame } from '@/domain/setup/create-game';
import { FakeClock } from '@/infrastructure/clock/system-clock';
import { createLoopbackNetwork } from '@/infrastructure/net/loopback-transport';
import { SeededRng } from '@/infrastructure/rng/seeded-rng';
import { MemoryStorage } from '@/infrastructure/storage/memory-storage';
import type { PlayerId } from '@/domain/model/ids';

const P1 = 'p_1' as PlayerId;
const P2 = 'p_2' as PlayerId;

function makeInitialState(seed = 12) {
  const created = createGame(
    {
      players: [
        { id: P1, name: 'Ana', color: 'blue', kind: 'human' },
        { id: P2, name: 'Beto', color: 'red', kind: 'human' },
      ],
    },
    new SeededRng(seed),
    CLASSIC_BOARD_INDEX
  );
  if (!created.ok) throw new Error(`Setup failed: ${created.error.code}`);
  return created.value.state;
}

describe('applyOperatorCommand & GameAuthority moderation gate', () => {
  it('adds armies immutably, validates bounds, and emits OperatorArmiesAdded', () => {
    const state = makeInitialState();
    const beforeArmies = state.territories.brasil.armies;

    const okRes = applyOperatorCommand(state, {
      type: 'AddArmies',
      territoryId: 'brasil',
      amount: 10,
    });
    expect(okRes.ok).toBe(true);
    if (okRes.ok) {
      expect(okRes.value.state.territories.brasil.armies).toBe(beforeArmies + 10);
      expect(state.territories.brasil.armies).toBe(beforeArmies);
      expect(okRes.value.state.version).toBe(state.version + 1);
      expect(okRes.value.events[0]?.type).toBe('OperatorArmiesAdded');
    }

    expect(
      applyOperatorCommand(state, { type: 'AddArmies', territoryId: 'brasil', amount: 0 }).ok
    ).toBe(false);
    expect(
      applyOperatorCommand(state, {
        type: 'AddArmies',
        territoryId: 'brasil',
        amount: MAX_OPERATOR_ADD_ARMIES + 1,
      }).ok
    ).toBe(false);
    expect(
      applyOperatorCommand(
        { ...state, phase: 'gameOver' },
        { type: 'AddArmies', territoryId: 'brasil', amount: 1 }
      ).ok
    ).toBe(false);
  });

  it('skips turn from reinforce and safely settles pendingOccupation without awarding a card', () => {
    const state = makeInitialState();
    const nextRes = applyOperatorCommand(state, { type: 'SkipTurn' });
    expect(nextRes.ok).toBe(true);
    if (nextRes.ok) {
      expect(nextRes.value.state.currentPlayerIndex).toBe(1);
      expect(nextRes.value.state.phase).toBe('reinforce');
      expect(nextRes.value.events.some((e) => e.type === 'OperatorTurnSkipped')).toBe(true);
      expect(nextRes.value.events.some((e) => e.type === 'TurnStarted')).toBe(true);
    }

    // Pending occupation state with 0 armies on target territory.
    const withPending = {
      ...state,
      phase: 'attack' as const,
      conqueredThisTurn: true,
      territories: {
        ...state.territories,
        brasil: { ownerId: P1, armies: 4, fortifiedIn: 0 },
        argentina: { ownerId: P1, armies: 0, fortifiedIn: 0 },
      },
      pendingOccupation: {
        from: 'brasil' as const,
        to: 'argentina' as const,
        min: 1,
        max: 3,
      },
    };
    const skippedPending = applyOperatorCommand(withPending, { type: 'SkipTurn' });
    expect(skippedPending.ok).toBe(true);
    if (skippedPending.ok) {
      expect(skippedPending.value.state.pendingOccupation).toBeNull();
      expect(skippedPending.value.state.territories.argentina.armies).toBeGreaterThanOrEqual(1);
      expect(skippedPending.value.state.territories.brasil.armies).toBeGreaterThanOrEqual(1);
      expect(skippedPending.value.state.players[0]?.hand).toHaveLength(0);
      expect(skippedPending.value.state.currentPlayerIndex).toBe(1);
    }
  });

  it('gates GameAuthority.executeOperatorCommand behind canExecuteOperatorActions()', () => {
    const network = createLoopbackNetwork();
    const clock = new FakeClock();
    let isOperator = false;

    const authority = new GameAuthority({
      roomCode: 'MOD123',
      transport: network.host,
      rng: new SeededRng(33),
      clock,
      storage: new MemoryStorage(),
      canExecuteOperatorActions: () => isOperator,
    });

    const host = new ClientSession({
      roomCode: 'MOD123',
      playerName: 'Admin',
      preferredColor: 'blue',
      transport: network.connectClient('conn_admin'),
      clock,
      storage: new MemoryStorage(),
      rng: new SeededRng(1),
    });
    const guest = new ClientSession({
      roomCode: 'MOD123',
      playerName: 'Guest',
      preferredColor: 'red',
      transport: network.connectClient('conn_guest'),
      clock,
      storage: new MemoryStorage(),
      rng: new SeededRng(2),
    });

    host.startGame();
    const initialBrasil = authority.getGameState()!.territories.brasil.armies;

    const denied = authority.executeOperatorCommand({
      type: 'AddArmies',
      territoryId: 'brasil',
      amount: 5,
    });
    expect(denied.ok).toBe(false);
    expect(authority.getGameState()!.territories.brasil.armies).toBe(initialBrasil);

    isOperator = true;
    const allowed = authority.executeOperatorCommand({
      type: 'AddArmies',
      territoryId: 'brasil',
      amount: 7,
    });
    expect(allowed.ok).toBe(true);
    expect(authority.getGameState()!.territories.brasil.armies).toBe(initialBrasil + 7);
    expect(guest.getSnapshot().view?.territories.brasil.armies).toBe(initialBrasil + 7);

    const skipped = authority.executeOperatorCommand({ type: 'SkipTurn' });
    expect(skipped.ok).toBe(true);
    expect(guest.getSnapshot().view?.currentPlayerIndex).toBe(1);

    guest.dispose();
    host.dispose();
    authority.dispose();
  });
});

