import { describe, expect, it } from 'vitest';
import { CLASSIC_BOARD_INDEX } from '@/domain/board/classic-board';
import { applyCommand } from '@/domain/commands/apply-command';
import type { GameState } from '@/domain/model/entities';
import { asPlayerId } from '@/domain/model/ids';
import { calculateReinforcements, getOwnedTerritories } from '@/domain/rules/reinforcement';
import { createGame } from '@/domain/setup/create-game';
import { SeededRng } from '@/infrastructure/rng/seeded-rng';

function makeState(continentBonusRestricted = true): GameState {
  const rng = new SeededRng(10);
  const res = createGame(
    {
      players: [
        { id: asPlayerId('p1'), name: 'Ana', color: 'blue', kind: 'human' },
        { id: asPlayerId('p2'), name: 'Beto', color: 'red', kind: 'human' },
      ],
      rules: { continentBonusRestricted },
    },
    rng
  );
  if (!res.ok) throw new Error('Failed to create game');
  return res.value.state;
}

describe('Reinforcements (RN-13..RN-16, SEC-03)', () => {
  it('RN-13 / RN-14 / RN-15: separates continent bonus into restricted pool by default', () => {
    const base = makeState(true);
    const active = base.players[base.currentPlayerIndex]!;
    const other = base.players[1 - base.currentPlayerIndex]!;

    // Give active player all of South America (4 territories) + 1 more in NA = 5 total.
    const territories = { ...base.territories };
    for (const t of CLASSIC_BOARD_INDEX.board.territories) {
      const owns =
        t.continent === 'sa' || t.id === 'alasca';
      territories[t.id] = { ownerId: owns ? active.id : other.id, armies: 1, fortifiedIn: 0 };
    }

    const pool = calculateReinforcements(active.id, territories, base.rules, CLASSIC_BOARD_INDEX);
    expect(pool.free).toBe(3); // max(3, floor(5/2)) = 3
    expect(pool.byContinent).toEqual({ sa: 2 });

    const freePool = calculateReinforcements(
      active.id,
      territories,
      { ...base.rules, continentBonusRestricted: false },
      CLASSIC_BOARD_INDEX
    );
    expect(freePool.free).toBe(5);
    expect(freePool.byContinent).toEqual({});

    // RN-14: Placing on alasca BEFORE South America bonus is exhausted must fail.
    const restrictedState: GameState = { ...base, territories, reinforcements: pool };
    const badPlace = applyCommand(
      restrictedState,
      { type: 'PlaceArmies', actorId: active.id, territoryId: 'alasca', amount: 1 },
      new SeededRng(1)
    );
    expect(badPlace.ok).toBe(false);
    if (!badPlace.ok) expect(badPlace.error.code).toBe('NOT_ENOUGH_REINFORCEMENTS');

    // Placing 2 on brasil consumes SA bonus first, unlocking free=3.
    const okPlace = applyCommand(
      restrictedState,
      { type: 'PlaceArmies', actorId: active.id, territoryId: 'brasil', amount: 2 },
      new SeededRng(1)
    );
    expect(okPlace.ok).toBe(true);
    if (!okPlace.ok) return;
    expect(okPlace.value.state.reinforcements).toEqual({ free: 3, byContinent: {} });

    // Once SA bonus is zeroed, free troops can be placed freely on alasca.
    const okFree = applyCommand(
      okPlace.value.state,
      { type: 'PlaceArmies', actorId: active.id, territoryId: 'alasca', amount: 3 },
      new SeededRng(1)
    );
    expect(okFree.ok).toBe(true);

    // RN-16: Undo restores both territory armies and exact continent pool.
    const undone = applyCommand(
      okPlace.value.state,
      { type: 'UndoPlaceArmies', actorId: active.id },
      new SeededRng(1)
    );
    expect(undone.ok).toBe(true);
    if (!undone.ok) return;
    expect(undone.value.state.territories.brasil.armies).toBe(1);
    expect(undone.value.state.reinforcements).toEqual({ free: 3, byContinent: { sa: 2 } });
  });

  it('SEC-03: rejects negative, zero, fractional, or NaN placement amounts', () => {
    const state = makeState(true);
    const active = state.players[state.currentPlayerIndex]!;
    const owned = getOwnedTerritories(active.id, state.territories, CLASSIC_BOARD_INDEX)[0]!;

    for (const amount of [0, -1, -99, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      const res = applyCommand(
        state,
        { type: 'PlaceArmies', actorId: active.id, territoryId: owned, amount },
        new SeededRng(1)
      );
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.error.code).toBe('INVALID_AMOUNT');
    }
  });

  it('RN-15: blocks leaving reinforce phase while armies remain', () => {
    const state = makeState(true);
    const active = state.players[state.currentPlayerIndex]!;
    const res = applyCommand(state, { type: 'EndPhase', actorId: active.id }, new SeededRng(1));
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe('REINFORCEMENTS_REMAINING');
  });

  it('RN-16: rejects undo when disabled or history empty', () => {
    const state = makeState(true);
    const active = state.players[state.currentPlayerIndex]!;

    const emptyUndo = applyCommand(
      state,
      { type: 'UndoPlaceArmies', actorId: active.id },
      new SeededRng(1)
    );
    expect(emptyUndo.ok).toBe(false);
    if (!emptyUndo.ok) expect(emptyUndo.error.code).toBe('NOTHING_TO_UNDO');

    const disabled: GameState = {
      ...state,
      rules: { ...state.rules, allowReinforceUndo: false },
    };
    const disabledUndo = applyCommand(
      disabled,
      { type: 'UndoPlaceArmies', actorId: active.id },
      new SeededRng(1)
    );
    expect(disabledUndo.ok).toBe(false);
    if (!disabledUndo.ok) expect(disabledUndo.error.code).toBe('UNDO_DISABLED');
  });
});

