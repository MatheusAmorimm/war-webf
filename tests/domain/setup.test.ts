import { describe, expect, it } from 'vitest';
import { CLASSIC_BOARD } from '@/domain/board/classic-board';
import { asPlayerId } from '@/domain/model/ids';
import { DEFAULT_GAME_RULES } from '@/domain/model/rules';
import { createGame } from '@/domain/setup/create-game';
import { SeededRng } from '@/infrastructure/rng/seeded-rng';

const basePlayers = [
  { id: asPlayerId('p1'), name: 'Ana', color: 'blue' as const, kind: 'human' as const },
  { id: asPlayerId('p2'), name: 'Beto', color: 'red' as const, kind: 'human' as const },
  { id: asPlayerId('p3'), name: 'Caio', color: 'green' as const, kind: 'human' as const },
  { id: asPlayerId('p4'), name: 'Davi', color: 'white' as const, kind: 'bot' as const },
];

describe('Game setup (RN-01..RN-05, RN-20)', () => {
  it('RN-01 / RN-02: rejects invalid player counts, duplicate ids, or duplicate/invalid colors', () => {
    const rng = new SeededRng(1);
    const onePlayer = createGame({ players: [basePlayers[0]!] }, rng);
    expect(onePlayer.ok).toBe(false);
    if (!onePlayer.ok) expect(onePlayer.error.code).toBe('INVALID_PLAYER_COUNT');

    const dupId = createGame(
      { players: [basePlayers[0]!, { ...basePlayers[1]!, id: basePlayers[0]!.id }] },
      rng
    );
    expect(dupId.ok).toBe(false);
    if (!dupId.ok) expect(dupId.error.code).toBe('DUPLICATE_PLAYER_ID');

    const dupColor = createGame(
      { players: [basePlayers[0]!, { ...basePlayers[1]!, color: 'blue' }] },
      rng
    );
    expect(dupColor.ok).toBe(false);
    if (!dupColor.ok) expect(dupColor.error.code).toBe('DUPLICATE_PLAYER_COLOR');

    const badColor = createGame(
      {
        players: [
          basePlayers[0]!,
          { ...basePlayers[1]!, color: 'cyan' as unknown as 'red' },
        ],
      },
      rng
    );
    expect(badColor.ok).toBe(false);
    if (!badColor.ok) expect(badColor.error.code).toBe('INVALID_PLAYER_COLOR');
  });

  it('RN-03: distributes all 42 territories round-robin with 1 army each', () => {
    const result = createGame({ players: basePlayers }, new SeededRng(42));
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const { state } = result.value;
    const counts = new Map<string, number>();
    for (const territory of CLASSIC_BOARD.territories) {
      const ts = state.territories[territory.id];
      expect(ts.armies).toBe(1);
      expect(ts.fortifiedIn).toBe(0);
      counts.set(ts.ownerId, (counts.get(ts.ownerId) ?? 0) + 1);
    }

    // 42 / 4 = 10 remainder 2 -> two players with 11, two with 10
    const sorted = [...counts.values()].sort((a, b) => b - a);
    expect(sorted).toEqual([11, 11, 10, 10]);
  });

  it('RN-04: randomizes player order deterministically with SeededRng', () => {
    const orderA = createGame({ players: basePlayers }, new SeededRng(100));
    const orderB = createGame({ players: basePlayers }, new SeededRng(100));
    const orders = new Set<string>();
    for (let seed = 1; seed <= 20; seed++) {
      const res = createGame({ players: basePlayers }, new SeededRng(seed));
      if (res.ok) orders.add(res.value.state.players.map((p) => p.id).join(','));
    }

    expect(orderA.ok && orderB.ok).toBe(true);
    if (orderA.ok && orderB.ok) {
      expect(orderA.value.state.players.map((p) => p.id)).toEqual(
        orderB.value.state.players.map((p) => p.id)
      );
    }
    expect(orders.size).toBeGreaterThan(1);
  });

  it('RN-05 / RN-52: deals 100% unique objectives across 2..6 players without absent or self destroy targets', () => {
    const palette = ['blue', 'red', 'green', 'white', 'orange', 'purple'] as const;
    for (let count = 2; count <= 6; count++) {
      const players = Array.from({ length: count }, (_, idx) => ({
        id: asPlayerId(`p${idx + 1}`),
        name: `Player ${idx + 1}`,
        color: palette[idx]!,
        kind: 'human' as const,
      }));
      for (let seed = 1; seed <= 40; seed++) {
        const res = createGame({ players }, new SeededRng(seed * 13 + count));
        expect(res.ok).toBe(true);
        if (!res.ok) return;

        const { state, events } = res.value;
        const objIds = state.players.map((p) => p.objective?.id);
        expect(new Set(objIds).size).toBe(state.players.length);
        expect(events.some((e) => e.type === 'ObjectiveConverted')).toBe(false);

        for (const player of state.players) {
          const obj = player.objective;
          expect(obj).not.toBeNull();
          if (obj?.type === 'destroy') {
            expect(obj.convertedTo24).toBe(false);
            expect(obj.targetColor).not.toBe(player.color);
            expect(state.players.some((p) => p.color === obj.targetColor)).toBe(true);
          }
        }
      }
    }
  });

  it('RN-20: generates 44 cards with randomized balanced shapes (14 triangle, 14 square, 14 circle, 2 wild)', () => {
    const res1 = createGame({ players: basePlayers }, new SeededRng(7));
    const res2 = createGame({ players: basePlayers }, new SeededRng(99));
    expect(res1.ok && res2.ok).toBe(true);
    if (!res1.ok || !res2.ok) return;

    const deck1 = res1.value.state.deck;
    const deck2 = res2.value.state.deck;
    expect(deck1).toHaveLength(44);

    const shapeCounts = { triangle: 0, square: 0, circle: 0, wild: 0 };
    const map1 = new Map<string, string>();
    for (const card of deck1) {
      if (card.kind === 'wild') {
        shapeCounts.wild++;
      } else {
        shapeCounts[card.shape]++;
        map1.set(card.territoryId, card.shape);
      }
    }

    expect(shapeCounts).toEqual({ triangle: 14, square: 14, circle: 14, wild: 2 });

    // Confirm shapes are randomized between different seeds.
    let differences = 0;
    for (const card of deck2) {
      if (card.kind === 'territory' && map1.get(card.territoryId) !== card.shape) {
        differences++;
      }
    }
    expect(differences).toBeGreaterThan(0);
  });

  it('RN-60 / RN-61: supports domination mode and defaults to adjacentOnce fortify', () => {
    expect(DEFAULT_GAME_RULES.fortifyMode).toBe('adjacentOnce');
    const res = createGame(
      { players: basePlayers, rules: { victoryMode: 'domination' } },
      new SeededRng(3)
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.value.state.players.every((p) => p.objective?.type === 'domination')).toBe(true);
  });
});

