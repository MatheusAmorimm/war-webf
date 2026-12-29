import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { CLASSIC_BOARD_INDEX } from '@/domain/board/classic-board';
import { applyCommand } from '@/domain/commands/apply-command';
import type { GameState } from '@/domain/model/entities';
import { asPlayerId } from '@/domain/model/ids';
import { getOwnedTerritories } from '@/domain/rules/reinforcement';
import { createGame } from '@/domain/setup/create-game';
import { SeededRng } from '@/infrastructure/rng/seeded-rng';

function assertInvariants(state: GameState): void {
  // RN-06: Total cards in game is always 44.
  const totalCards =
    state.deck.length +
    state.discard.length +
    state.players.reduce((sum, p) => sum + p.hand.length, 0);
  expect(totalCards).toBe(44);

  // RN-06: Every territory has an owner and >= 1 army (except during pendingOccupation).
  for (const territory of CLASSIC_BOARD_INDEX.board.territories) {
    const tState = state.territories[territory.id];
    const owner = state.players.find((p) => p.id === tState.ownerId);
    expect(owner).toBeDefined();
    if (state.pendingOccupation?.to === territory.id) {
      expect(tState.armies).toBe(0);
    } else {
      expect(tState.armies).toBeGreaterThanOrEqual(1);
    }
  }

  // RN-05 / RN-52: In objective mode, all players always hold unique objectives.
  if (state.rules.victoryMode === 'objective') {
    const objIds = state.players.map((p) => p.objective?.id);
    expect(new Set(objIds).size).toBe(state.players.length);
  }

  // RN-06 / RN-57: Alive players own >= 1 territory; eliminated non-surrendered own 0; surrendered keep hand empty.
  for (const player of state.players) {
    const ownedCount = getOwnedTerritories(player.id, state.territories, CLASSIC_BOARD_INDEX).length;
    if (player.alive) {
      expect(ownedCount).toBeGreaterThanOrEqual(1);
    } else if (player.surrendered) {
      expect(player.hand).toHaveLength(0);
    } else {
      expect(ownedCount).toBe(0);
    }
  }
}

describe('RN-06 property-based invariants', () => {
  it('preserves all permanent invariants across random command sequences', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 100000 }),
        fc.integer({ min: 2, max: 6 }),
        fc.array(fc.integer({ min: 0, max: 41 }), { minLength: 10, maxLength: 60 }),
        (seed, playerCount, choices) => {
          const colors = ['blue', 'yellow', 'red', 'purple', 'white', 'green'] as const;
          const rng = new SeededRng(seed);
          const created = createGame(
            {
              players: Array.from({ length: playerCount }, (_, idx) => ({
                id: asPlayerId(`p${idx}`),
                name: `Player ${idx}`,
                color: colors[idx]!,
                kind: 'human' as const,
              })),
            },
            rng
          );
          expect(created.ok).toBe(true);
          if (!created.ok) return;

          let state = created.value.state;
          assertInvariants(state);

          for (const choice of choices) {
            if (state.phase === 'gameOver') break;
            const active = state.players[state.currentPlayerIndex]!;
            const owned = getOwnedTerritories(active.id, state.territories, CLASSIC_BOARD_INDEX);
            const prevVersion = state.version;

            if (state.pendingOccupation) {
              const res = applyCommand(
                state,
                { type: 'Occupy', actorId: active.id, amount: state.pendingOccupation.min },
                rng
              );
              if (res.ok) {
                state = res.value.state;
                expect(state.version).toBe(prevVersion + 1);
              }
            } else if (state.phase === 'reinforce') {
              const tid = owned[choice % owned.length]!;
              const place = applyCommand(
                state,
                { type: 'PlaceArmies', actorId: active.id, territoryId: tid, amount: 1 },
                rng
              );
              if (place.ok) {
                state = place.value.state;
              } else {
                const end = applyCommand(state, { type: 'EndPhase', actorId: active.id }, rng);
                if (end.ok) state = end.value.state;
              }
            } else if (state.phase === 'attack') {
              const from = owned[choice % owned.length]!;
              const fromState = state.territories[from];
              const enemyAdj = CLASSIC_BOARD_INDEX.territoriesById[from].neighbors.find(
                (n) => state.territories[n].ownerId !== active.id
              );
              if (fromState.armies >= 2 && enemyAdj) {
                const atk = applyCommand(
                  state,
                  {
                    type: 'Attack',
                    actorId: active.id,
                    from,
                    to: enemyAdj,
                    diceCount: Math.min(3, fromState.armies - 1),
                  },
                  rng
                );
                if (atk.ok) {
                  state = atk.value.state;
                } else {
                  const end = applyCommand(state, { type: 'EndPhase', actorId: active.id }, rng);
                  if (end.ok) state = end.value.state;
                }
              } else {
                const end = applyCommand(state, { type: 'EndPhase', actorId: active.id }, rng);
                if (end.ok) state = end.value.state;
              }
            } else {
              const end = applyCommand(state, { type: 'EndPhase', actorId: active.id }, rng);
              if (end.ok) state = end.value.state;
            }

            assertInvariants(state);
          }
        }
      ),
      { numRuns: 50 }
    );
  });
});

