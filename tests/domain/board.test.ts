import { describe, expect, it } from 'vitest';
import { CLASSIC_BOARD, CLASSIC_BOARD_INDEX } from '@/domain/board/classic-board';
import type { ContinentId, TerritoryId } from '@/domain/board/types';

describe('CLASSIC_BOARD invariants (docs/02-mapa-e-territorios.md)', () => {
  it('has 42 territories across 6 continents with official counts and bonuses', () => {
    expect(CLASSIC_BOARD.territories).toHaveLength(42);
    expect(CLASSIC_BOARD.continents).toHaveLength(6);

    const expected: Record<ContinentId, { count: number; bonus: number }> = {
      na: { count: 9, bonus: 5 },
      sa: { count: 4, bonus: 2 },
      eu: { count: 7, bonus: 5 },
      af: { count: 6, bonus: 3 },
      as: { count: 12, bonus: 7 },
      oc: { count: 4, bonus: 2 },
    };

    for (const continent of CLASSIC_BOARD.continents) {
      expect(CLASSIC_BOARD_INDEX.territoriesByContinent[continent.id]).toHaveLength(
        expected[continent.id].count
      );
      expect(continent.bonus).toBe(expected[continent.id].bonus);
    }
  });

  it('has 80 strictly symmetric undirected edges and no self-loops (per ADR-006, ADR-007, ADR-008)', () => {
    const uniqueEdges = new Set<string>();

    for (const territory of CLASSIC_BOARD.territories) {
      for (const neighborId of territory.neighbors) {
        expect(neighborId).not.toBe(territory.id);
        expect(CLASSIC_BOARD_INDEX.territoriesById[neighborId]).toBeDefined();
        expect(CLASSIC_BOARD_INDEX.isAdjacent(neighborId, territory.id)).toBe(true);

        const edgeKey = [territory.id, neighborId].sort().join('--');
        uniqueEdges.add(edgeKey);
      }
    }

    expect(uniqueEdges.size).toBe(80);
    expect(CLASSIC_BOARD_INDEX.isAdjacent('congo', 'egito')).toBe(true);
    expect(CLASSIC_BOARD_INDEX.isAdjacent('egito', 'congo')).toBe(true);
    expect(CLASSIC_BOARD_INDEX.isAdjacent('egito', 'franca')).toBe(true);
    expect(CLASSIC_BOARD_INDEX.isAdjacent('franca', 'egito')).toBe(true);
    expect(CLASSIC_BOARD_INDEX.isAdjacent('argelia', 'sudao')).toBe(false);
    expect(CLASSIC_BOARD_INDEX.isAdjacent('sudao', 'argelia')).toBe(false);
    expect(CLASSIC_BOARD_INDEX.isAdjacent('moscou', 'alemanha')).toBe(false);
    expect(CLASSIC_BOARD_INDEX.isAdjacent('alemanha', 'moscou')).toBe(false);
    expect(CLASSIC_BOARD_INDEX.isAdjacent('ottawa', 'groenlandia')).toBe(false);
    expect(CLASSIC_BOARD_INDEX.isAdjacent('groenlandia', 'ottawa')).toBe(false);
    expect(CLASSIC_BOARD_INDEX.isAdjacent('california', 'ottawa')).toBe(false);
    expect(CLASSIC_BOARD_INDEX.isAdjacent('ottawa', 'california')).toBe(false);
  });

  it('is fully connected', () => {
    const start = CLASSIC_BOARD.territories[0]?.id as TerritoryId;
    const visited = new Set<TerritoryId>([start]);
    const queue: TerritoryId[] = [start];

    while (queue.length > 0) {
      const current = queue.shift() as TerritoryId;
      for (const neighbor of CLASSIC_BOARD_INDEX.territoriesById[current].neighbors) {
        if (!visited.has(neighbor)) {
          visited.add(neighbor);
          queue.push(neighbor);
        }
      }
    }

    expect(visited.size).toBe(42);
  });
});

