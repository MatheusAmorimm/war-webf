import { describe, expect, it } from 'vitest';
import { CLASSIC_BOARD_INDEX } from '@/domain/board/classic-board';
import { applyCommand } from '@/domain/commands/apply-command';
import type { GameState } from '@/domain/model/entities';
import { asObjectiveId, asPlayerId } from '@/domain/model/ids';
import { createGame } from '@/domain/setup/create-game';
import { SeededRng } from '@/infrastructure/rng/seeded-rng';

function makeGame(playerCount: 2 | 3, seed = 10): GameState {
  const palette = ['blue', 'red', 'green'] as const;
  const res = createGame(
    {
      players: Array.from({ length: playerCount }, (_, idx) => ({
        id: asPlayerId(`p${idx + 1}`),
        name: `Player ${idx + 1}`,
        color: palette[idx]!,
        kind: 'human' as const,
      })),
    },
    new SeededRng(seed)
  );
  if (!res.ok) throw new Error('Setup failed');
  return res.value.state;
}

describe('Surrender (RN-57)', () => {
  it('RN-57: in a 2-player game, active or out-of-turn surrender grants immediate lastStanding victory and discards hand', () => {
    const base = makeGame(2, 11);
    const active = base.players[base.currentPlayerIndex]!;
    const other = base.players.find((p) => p.id !== active.id)!;

    // Move 2 cards from deck to other player's hand so we verify 44-card conservation.
    const movedCards = base.deck.slice(0, 2);
    const stateWithCards: GameState = {
      ...base,
      deck: base.deck.slice(2),
      players: base.players.map((p) => (p.id === other.id ? { ...p, hand: movedCards } : p)),
    };

    // Out-of-turn surrender
    const resOther = applyCommand(
      stateWithCards,
      { type: 'Surrender', actorId: other.id },
      new SeededRng(99)
    );
    expect(resOther.ok).toBe(true);
    if (!resOther.ok) return;

    expect(resOther.value.state.phase).toBe('gameOver');
    expect(resOther.value.state.winner).toEqual({
      playerId: active.id,
      reason: 'lastStanding',
    });
    expect(resOther.value.state.discard).toHaveLength(2);
    const surrenderedOther = resOther.value.state.players.find((p) => p.id === other.id)!;
    expect(surrenderedOther.alive).toBe(false);
    expect(surrenderedOther.surrendered).toBe(true);
    expect(surrenderedOther.eliminatedBy).toBeNull();
    expect(surrenderedOther.hand).toHaveLength(0);

    // Total cards = 44 (RN-06)
    const totalCards =
      resOther.value.state.deck.length +
      resOther.value.state.discard.length +
      resOther.value.state.players.reduce((s, p) => s + p.hand.length, 0);
    expect(totalCards).toBe(44);

    // Active player surrender also yields immediate victory to opponent.
    const resActive = applyCommand(base, { type: 'Surrender', actorId: active.id }, new SeededRng(99));
    expect(resActive.ok).toBe(true);
    if (!resActive.ok) return;
    expect(resActive.value.state.winner).toEqual({
      playerId: other.id,
      reason: 'lastStanding',
    });
  });

  it('RN-57: in a 3-player game, out-of-turn surrender keeps passive garrison territories and leaves active turn undisturbed', () => {
    const base = makeGame(3, 17);
    const active = base.players[base.currentPlayerIndex]!;
    const quitting = base.players.find((p) => p.id !== active.id)!;
    const survivor = base.players.find((p) => p.id !== active.id && p.id !== quitting.id)!;

    // Assign territories cleanly so active can attack quitting's last passive territory afterwards.
    const territories = { ...base.territories };
    for (const t of CLASSIC_BOARD_INDEX.board.territories) {
      if (t.id === 'brasil') {
        territories[t.id] = { ownerId: active.id, armies: 5, fortifiedIn: 0 };
      } else if (t.id === 'argentina') {
        territories[t.id] = { ownerId: quitting.id, armies: 1, fortifiedIn: 0 };
      } else {
        territories[t.id] = { ownerId: survivor.id, armies: 2, fortifiedIn: 0 };
      }
    }

    const state: GameState = {
      ...base,
      round: 2,
      phase: 'attack',
      reinforcements: { free: 0, byContinent: {} },
      territories,
      players: base.players.map((p) =>
        p.id === survivor.id
          ? {
              ...p,
              objective: {
                id: asObjectiveId(`destroy_${quitting.color}`),
                type: 'destroy',
                targetColor: quitting.color,
                convertedTo24: false,
              },
            }
          : p
      ),
    };

    const res = applyCommand(state, { type: 'Surrender', actorId: quitting.id }, new SeededRng(3));
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const after = res.value.state;
    expect(after.phase).toBe('attack');
    expect(after.currentPlayerIndex).toBe(state.currentPlayerIndex);
    expect(after.winner).toBeNull();
    // Passive garrison stays owned by quitting player with same army count.
    expect(after.territories.argentina.ownerId).toBe(quitting.id);
    expect(after.territories.argentina.armies).toBe(1);

    // Survivor's destroy objective targeting quitting color was reassigned to an unused unique objective.
    const nextSurvivor = after.players.find((p) => p.id === survivor.id)!;
    expect(nextSurvivor.objective?.id).not.toBe(asObjectiveId(`destroy_${quitting.color}`));
    expect(
      new Set(after.players.map((p) => p.objective?.id)).size
    ).toBe(after.players.length);
    const convEvent = res.value.events.find((e) => e.type === 'ObjectiveConverted');
    expect(convEvent).toBeDefined();
    if (convEvent?.type === 'ObjectiveConverted') {
      expect(convEvent.reason).toBe('targetSurrendered');
      expect(convEvent.newObjectiveId).toBe(nextSurvivor.objective?.id);
    }

    // Active player can attack and conquer the passive garrison cleanly without firing PlayerEliminated twice.
    const rolls = [6, 5, 4, 1];
    let idx = 0;
    const atk = applyCommand(
      after,
      { type: 'Attack', actorId: active.id, from: 'brasil', to: 'argentina', diceCount: 3 },
      { nextInt: () => rolls[idx++ % rolls.length]!, shuffle: <T>(x: readonly T[]) => [...x] }
    );
    expect(atk.ok).toBe(true);
    if (!atk.ok) return;
    expect(atk.value.events.some((e) => e.type === 'TerritoryConquered')).toBe(true);
    expect(atk.value.events.some((e) => e.type === 'PlayerEliminated')).toBe(false);

    // Already surrendered player cannot surrender again.
    const dup = applyCommand(atk.value.state, { type: 'Surrender', actorId: quitting.id }, new SeededRng(4));
    expect(dup.ok).toBe(false);
    if (!dup.ok) expect(dup.error.code).toBe('PLAYER_ALREADY_ELIMINATED');
  });

  it('RN-57 / RN-06: active player surrender during pendingOccupation auto-completes occupation with min armies and advances turn', () => {
    const base = makeGame(3, 29);
    const active = base.players[base.currentPlayerIndex]!;
    const territories = {
      ...base.territories,
      brasil: { ownerId: active.id, armies: 4, fortifiedIn: 0 },
      argentina: { ownerId: active.id, armies: 0, fortifiedIn: 0 },
    };
    const state: GameState = {
      ...base,
      round: 2,
      phase: 'attack',
      reinforcements: { free: 0, byContinent: {} },
      territories,
      pendingOccupation: { from: 'brasil', to: 'argentina', min: 1, max: 3 },
    };

    const res = applyCommand(state, { type: 'Surrender', actorId: active.id }, new SeededRng(5));
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const after = res.value.state;
    expect(after.pendingOccupation).toBeNull();
    expect(after.territories.brasil.armies).toBe(3);
    expect(after.territories.argentina.armies).toBe(1);
    expect(after.currentPlayerIndex).not.toBe(state.currentPlayerIndex);
    expect(after.phase).toBe('reinforce');
    expect(res.value.events.some((e) => e.type === 'OccupationCompleted')).toBe(true);
    expect(
      after.players.find((p) => p.id === active.id)?.surrendered
    ).toBe(true);
  });
});
