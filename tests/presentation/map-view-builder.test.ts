import { describe, expect, it } from 'vitest';
import { toPlayerView } from '@/application/session/player-view';
import type { GameState } from '@/domain/model/entities';
import { asPlayerId } from '@/domain/model/ids';
import { createGame } from '@/domain/setup/create-game';
import { SeededRng } from '@/infrastructure/rng/seeded-rng';
import { buildGameMapViewModel, getValidTargetsForSelection } from '@/presentation/store/map-view-builder';

function makeState(fortifyMode: 'connectedPath' | 'adjacentOnce'): GameState {
  const created = createGame(
    {
      players: [
        { id: asPlayerId('p1'), name: 'Ana', color: 'blue', kind: 'human' },
        { id: asPlayerId('p2'), name: 'Beto', color: 'red', kind: 'human' },
      ],
      rules: { fortifyMode },
    },
    new SeededRng(42)
  );
  if (!created.ok) throw new Error('Setup failed');
  const base = created.value.state;
  const active = base.players[base.currentPlayerIndex]!;
  const other = base.players[1 - base.currentPlayerIndex]!;

  const territories = { ...base.territories };
  for (const key of Object.keys(territories) as (keyof typeof territories)[]) {
    territories[key] = { ownerId: other.id, armies: 1, fortifiedIn: 0 };
  }
  territories.alasca = { ownerId: active.id, armies: 5, fortifiedIn: 0 };
  territories.vancouver = { ownerId: active.id, armies: 1, fortifiedIn: 0 };
  territories.california = { ownerId: active.id, armies: 1, fortifiedIn: 0 };
  territories.mexico = { ownerId: active.id, armies: 1, fortifiedIn: 0 };
  territories.argentina = { ownerId: active.id, armies: 2, fortifiedIn: 0 }; // isolated

  return {
    ...base,
    round: 2,
    phase: 'fortify',
    reinforcements: { free: 0, byContinent: {} },
    territories,
  };
}

describe('map-view-builder (RN-40, M4)', () => {
  it('highlights all connected own territories in connectedPath mode and skips isolated ones', () => {
    const state = makeState('connectedPath');
    const active = state.players[state.currentPlayerIndex]!;
    const view = toPlayerView(state, active.id);
    const targets = getValidTargetsForSelection(view, 'alasca', active.id);

    expect(targets.has('vancouver')).toBe(true);
    expect(targets.has('california')).toBe(true);
    expect(targets.has('mexico')).toBe(true);
    expect(targets.has('argentina')).toBe(false);

    const model = buildGameMapViewModel(view, 'alasca', active.id, true);
    expect(model.territories.alasca.highlight).toBe('selected');
    expect(model.territories.mexico.highlight).toBe('fortifyTarget');
    expect(model.territories.argentina.dimmed).toBe(true);
  });

  it('highlights only directly adjacent own territories in adjacentOnce mode', () => {
    const state = makeState('adjacentOnce');
    const active = state.players[state.currentPlayerIndex]!;
    const view = toPlayerView(state, active.id);
    const targets = getValidTargetsForSelection(view, 'alasca', active.id);

    expect(targets.has('vancouver')).toBe(true);
    expect(targets.has('california')).toBe(false);
    expect(targets.has('mexico')).toBe(false);
  });

  it('highlights adjacent enemies during attack phase', () => {
    const state: GameState = { ...makeState('connectedPath'), phase: 'attack' };
    const active = state.players[state.currentPlayerIndex]!;
    const view = toPlayerView(state, active.id);
    const targets = getValidTargetsForSelection(view, 'alasca', active.id);

    expect(targets.has('mackenzie')).toBe(true);
    expect(targets.has('vladivostok')).toBe(true);
    expect(targets.has('vancouver')).toBe(false); // own territory
  });
});

