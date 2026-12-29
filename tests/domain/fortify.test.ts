import { describe, expect, it } from 'vitest';
import { applyCommand } from '@/domain/commands/apply-command';
import type { GameState } from '@/domain/model/entities';
import { asPlayerId } from '@/domain/model/ids';
import { createGame } from '@/domain/setup/create-game';
import { SeededRng } from '@/infrastructure/rng/seeded-rng';

function makeFortifyState(
  fortifyMode: 'connectedPath' | 'adjacentOnce',
  occupiedArmiesCanFortify = true
): GameState {
  const res = createGame(
    {
      players: [
        { id: asPlayerId('p1'), name: 'Ana', color: 'blue', kind: 'human' },
        { id: asPlayerId('p2'), name: 'Beto', color: 'red', kind: 'human' },
      ],
      rules: { fortifyMode, occupiedArmiesCanFortify },
    },
    new SeededRng(9)
  );
  if (!res.ok) throw new Error('Setup failed');
  const base = res.value.state;
  const active = base.players[base.currentPlayerIndex]!;
  const other = base.players[1 - base.currentPlayerIndex]!;

  // Chain: alasca -> vancouver -> california -> mexico (all owned by active)
  // Cut off: argentina owned by active, peru & brasil owned by other
  const territories = { ...base.territories };
  for (const key of Object.keys(territories) as (keyof typeof territories)[]) {
    territories[key] = { ownerId: other.id, armies: 1, fortifiedIn: 0 };
  }
  territories.alasca = { ownerId: active.id, armies: 6, fortifiedIn: 0 };
  territories.vancouver = { ownerId: active.id, armies: 1, fortifiedIn: 0 };
  territories.california = { ownerId: active.id, armies: 1, fortifiedIn: 0 };
  territories.mexico = { ownerId: active.id, armies: 1, fortifiedIn: 0 };
  territories.argentina = { ownerId: active.id, armies: 2, fortifiedIn: 0 };

  return {
    ...base,
    round: 2,
    phase: 'fortify',
    reinforcements: { free: 0, byContinent: {} },
    territories,
  };
}

describe('Fortify modes (RN-40, RN-41, RN-42)', () => {
  it('RN-40 (connectedPath): allows moving across a connected chain of own territories', () => {
    const state = makeFortifyState('connectedPath');
    const active = state.players[state.currentPlayerIndex]!;

    const res = applyCommand(
      state,
      { type: 'Fortify', actorId: active.id, from: 'alasca', to: 'mexico', amount: 4 },
      new SeededRng(1)
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.state.territories.alasca.armies).toBe(2);
    expect(res.value.state.territories.mexico.armies).toBe(5);
    expect(res.value.state.territories.mexico.fortifiedIn).toBe(4);

    // RN-41: armies that arrived via fortify cannot move again this turn.
    const secondHop = applyCommand(
      res.value.state,
      { type: 'Fortify', actorId: active.id, from: 'mexico', to: 'california', amount: 1 },
      new SeededRng(1)
    );
    expect(secondHop.ok).toBe(false);
    if (!secondHop.ok) expect(secondHop.error.code).toBe('NOT_ENOUGH_ARMIES');
  });

  it('RN-40 (connectedPath): rejects moving to own territory cut off by enemies', () => {
    const state = makeFortifyState('connectedPath');
    const active = state.players[state.currentPlayerIndex]!;
    const res = applyCommand(
      state,
      { type: 'Fortify', actorId: active.id, from: 'alasca', to: 'argentina', amount: 2 },
      new SeededRng(1)
    );
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe('NO_CONNECTED_PATH');
  });

  it('RN-40 (adjacentOnce): rejects non-adjacent move and accepts adjacent move', () => {
    const state = makeFortifyState('adjacentOnce');
    const active = state.players[state.currentPlayerIndex]!;

    const nonAdj = applyCommand(
      state,
      { type: 'Fortify', actorId: active.id, from: 'alasca', to: 'mexico', amount: 2 },
      new SeededRng(1)
    );
    expect(nonAdj.ok).toBe(false);
    if (!nonAdj.ok) expect(nonAdj.error.code).toBe('NOT_ADJACENT');

    const adj = applyCommand(
      state,
      { type: 'Fortify', actorId: active.id, from: 'alasca', to: 'vancouver', amount: 2 },
      new SeededRng(1)
    );
    expect(adj.ok).toBe(true);
  });

  it('RN-41: respects occupiedArmiesCanFortify flag on occupation', () => {
    const base = makeFortifyState('connectedPath', false);
    const active = base.players[base.currentPlayerIndex]!;
    const occupiedState: GameState = {
      ...base,
      pendingOccupation: { from: 'alasca', to: 'mexico', min: 1, max: 3 },
      territories: {
        ...base.territories,
        mexico: { ownerId: active.id, armies: 0, fortifiedIn: 0 },
      },
    };
    const res = applyCommand(
      occupiedState,
      { type: 'Occupy', actorId: active.id, amount: 3 },
      new SeededRng(1)
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.state.territories.mexico.fortifiedIn).toBe(3);
  });

  it('RN-42: resets fortifiedIn when turn ends', () => {
    const state = makeFortifyState('connectedPath');
    const active = state.players[state.currentPlayerIndex]!;
    const moved = applyCommand(
      state,
      { type: 'Fortify', actorId: active.id, from: 'alasca', to: 'mexico', amount: 2 },
      new SeededRng(1)
    );
    expect(moved.ok).toBe(true);
    if (!moved.ok) return;

    const ended = applyCommand(
      moved.value.state,
      { type: 'EndPhase', actorId: active.id },
      new SeededRng(1)
    );
    expect(ended.ok).toBe(true);
    if (!ended.ok) return;
    expect(ended.value.state.territories.mexico.fortifiedIn).toBe(0);
    expect(ended.value.state.phase).toBe('reinforce');
  });
});

