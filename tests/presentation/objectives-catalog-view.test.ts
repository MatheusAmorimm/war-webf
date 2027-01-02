import { describe, expect, it } from 'vitest';
import type { PlayerView } from '@/application/protocol/messages';
import { toPlayerView } from '@/application/session/player-view';
import { CLASSIC_BOARD_INDEX } from '@/domain/board/classic-board';
import type { PlayerId } from '@/domain/model/ids';
import { createOfficialObjectiveDeck } from '@/domain/rules/objectives';
import { createGame } from '@/domain/setup/create-game';
import { SeededRng } from '@/infrastructure/rng/seeded-rng';
import { buildObjectivesCatalogGroups } from '@/presentation/store/objectives-catalog-view';

const P1 = 'p_1' as PlayerId;
const P2 = 'p_2' as PlayerId;
const P3 = 'p_3' as PlayerId;

function createView(victoryMode: 'objective' | 'domination' = 'objective'): PlayerView {
  const created = createGame(
    {
      players: [
        { id: P1, name: 'Ana', color: 'blue', kind: 'human' },
        { id: P2, name: 'Beto', color: 'red', kind: 'human' },
        { id: P3, name: 'Caio', color: 'green', kind: 'human' },
      ],
      rules: { victoryMode },
    },
    new SeededRng(7),
    CLASSIC_BOARD_INDEX
  );
  if (!created.ok) {
    throw new Error(`Unexpected setup error: ${created.error.code}`);
  }
  return toPlayerView(created.value.state, P1, null, null);
}

describe('buildObjectivesCatalogGroups', () => {
  it('lists all official objectives plus domination with no secret ownership metadata', () => {
    const view = createView('objective');
    const groups = buildObjectivesCatalogGroups(view);
    const total = groups.reduce((sum, g) => sum + g.items.length, 0);

    expect(total).toBe(createOfficialObjectiveDeck().length + 1);
    expect(groups.map((g) => g.id)).toEqual([
      'continents',
      'territories',
      'destroy',
      'domination',
    ]);
    expect(groups.find((g) => g.id === 'continents')?.items).toHaveLength(6);
    expect(groups.find((g) => g.id === 'territories')?.items).toHaveLength(2);
    expect(groups.find((g) => g.id === 'destroy')?.items).toHaveLength(8);
    expect(groups.find((g) => g.id === 'domination')?.items).toHaveLength(1);

    // Ensure no playerId or objective ownership leaks into any catalog entry.
    for (const group of groups) {
      for (const item of group.items) {
        const serialized = JSON.stringify(item);
        expect(serialized).not.toContain('p_1');
        expect(serialized).not.toContain('p_2');
        expect(serialized).not.toContain('p_3');
      }
    }
  });

  it('tags destroy statuses accurately and sorts active empires ahead of absent ones', () => {
    const base = createView('objective');
    const view: PlayerView = {
      ...base,
      players: base.players.map((p) => {
        if (p.color === 'red') return { ...p, alive: false, surrendered: false };
        if (p.color === 'green') return { ...p, alive: false, surrendered: true };
        return p;
      }),
    };

    const destroyItems =
      buildObjectivesCatalogGroups(view).find((g) => g.id === 'destroy')?.items ?? [];
    const byColor = new Map(destroyItems.map((i) => [i.targetColor, i.destroyStatus]));

    expect(byColor.get('blue')).toBe('active');
    expect(byColor.get('red')).toBe('eliminated');
    expect(byColor.get('green')).toBe('surrendered');
    expect(byColor.get('yellow')).toBe('absent');

    // Active empire must come before eliminated/surrendered, which must come before absent.
    expect(destroyItems[0]?.destroyStatus).toBe('active');
    expect(destroyItems[1]?.destroyStatus).toBe('eliminated');
    expect(destroyItems[2]?.destroyStatus).toBe('surrendered');
    expect(destroyItems[destroyItems.length - 1]?.destroyStatus).toBe('absent');
  });

  it('places domination group first when room victoryMode is domination', () => {
    const view = createView('domination');
    const groups = buildObjectivesCatalogGroups(view);
    expect(groups[0]?.id).toBe('domination');
  });
});

