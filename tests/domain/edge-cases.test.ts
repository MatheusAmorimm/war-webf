import { describe, expect, it } from 'vitest';
import { CLASSIC_BOARD_INDEX } from '@/domain/board/classic-board';
import { applyCommand } from '@/domain/commands/apply-command';
import type { Card, GameState } from '@/domain/model/entities';
import { asCardId, asObjectiveId, asPlayerId } from '@/domain/model/ids';
import type { RngPort } from '@/domain/ports';
import { canFortifyRoute, isConnectedOwnedPath } from '@/domain/rules/fortify';
import { evaluatePlayerVictory } from '@/domain/rules/objectives';
import { getOwnedTerritories, getTotalReinforcements } from '@/domain/rules/reinforcement';
import { createGame } from '@/domain/setup/create-game';
import { SeededRng } from '@/infrastructure/rng/seeded-rng';

function fixedRng(values: number[]): RngPort {
  let idx = 0;
  return {
    nextInt() {
      const value = values[idx % values.length]!;
      idx++;
      return value;
    },
    shuffle<T>(items: readonly T[]): T[] {
      return [...items];
    },
  };
}

function makeBaseState(overrides?: Partial<GameState['rules']>): GameState {
  const res = createGame(
    {
      players: [
        { id: asPlayerId('p1'), name: 'Ana', color: 'blue', kind: 'human' },
        { id: asPlayerId('p2'), name: 'Beto', color: 'red', kind: 'human' },
      ],
      ...(overrides ? { rules: overrides } : {}),
    },
    new SeededRng(17)
  );
  if (!res.ok) throw new Error('Setup failed');
  return res.value.state;
}

describe('Domain edge cases & error branches', () => {
  it('enforces turn ownership and gameOver guards in applyCommand', () => {
    const state = makeBaseState();
    const other = state.players[1 - state.currentPlayerIndex]!;
    const active = state.players[state.currentPlayerIndex]!;

    const wrongTurn = applyCommand(
      state,
      { type: 'EndPhase', actorId: other.id },
      new SeededRng(1)
    );
    expect(wrongTurn.ok).toBe(false);
    if (!wrongTurn.ok) expect(wrongTurn.error.code).toBe('NOT_YOUR_TURN');

    const overState: GameState = {
      ...state,
      phase: 'gameOver',
      winner: { playerId: active.id, reason: 'domination' },
    };
    const afterGameOver = applyCommand(
      overState,
      { type: 'EndPhase', actorId: active.id },
      new SeededRng(1)
    );
    expect(afterGameOver.ok).toBe(false);
    if (!afterGameOver.ok) expect(afterGameOver.error.code).toBe('GAME_OVER');
  });

  it('handles round 1 flow with and without fortify, plus conquest card draw & reshuffle', () => {
    const stateNoFortify = makeBaseState({ firstRoundNoAttack: true, firstRoundNoFortify: true });
    const pA = stateNoFortify.players[stateNoFortify.currentPlayerIndex]!;
    const r1Done = applyCommand(
      { ...stateNoFortify, reinforcements: { free: 0, byContinent: {} } },
      { type: 'EndPhase', actorId: pA.id },
      new SeededRng(1)
    );
    expect(r1Done.ok).toBe(true);
    if (!r1Done.ok) return;
    expect(r1Done.value.state.currentPlayerIndex).not.toBe(stateNoFortify.currentPlayerIndex);
    expect(r1Done.value.state.phase).toBe('reinforce');

    const stateWithFortify = makeBaseState({ firstRoundNoAttack: true, firstRoundNoFortify: false });
    const pB = stateWithFortify.players[stateWithFortify.currentPlayerIndex]!;
    const toFortify = applyCommand(
      { ...stateWithFortify, reinforcements: { free: 0, byContinent: {} } },
      { type: 'EndPhase', actorId: pB.id },
      new SeededRng(1)
    );
    expect(toFortify.ok).toBe(true);
    if (!toFortify.ok) return;
    expect(toFortify.value.state.phase).toBe('fortify');

    // Leaving attack phase after conquering draws a card and reshuffles empty deck from discard.
    const discardCard: Card = {
      id: asCardId('d_brasil'),
      kind: 'territory',
      territoryId: 'brasil',
      shape: 'circle',
    };
    const drawState: GameState = {
      ...stateNoFortify,
      round: 2,
      phase: 'attack',
      reinforcements: { free: 0, byContinent: {} },
      conqueredThisTurn: true,
      deck: [],
      discard: [discardCard],
    };
    const drawnEnd = applyCommand(
      drawState,
      { type: 'EndPhase', actorId: pA.id },
      new SeededRng(1)
    );
    expect(drawnEnd.ok).toBe(true);
    if (!drawnEnd.ok) return;
    expect(drawnEnd.value.events.some((e) => e.type === 'DeckReshuffled')).toBe(true);
    expect(drawnEnd.value.events.some((e) => e.type === 'CardDrawn')).toBe(true);
    expect(drawnEnd.value.state.phase).toBe('fortify');
  });

  it('validates all error paths for attack, blitz, occupy, fortify, trade, and place', () => {
    const base = makeBaseState();
    const active = base.players[base.currentPlayerIndex]!;
    const other = base.players[1 - base.currentPlayerIndex]!;
    const owned = getOwnedTerritories(active.id, base.territories, CLASSIC_BOARD_INDEX);

    const wrongPlacePhase = applyCommand(
      { ...base, phase: 'attack' },
      { type: 'PlaceArmies', actorId: active.id, territoryId: owned[0]!, amount: 1 },
      new SeededRng(1)
    );
    expect(wrongPlacePhase.ok).toBe(false);

    const notOwnerPlace = applyCommand(
      base,
      {
        type: 'PlaceArmies',
        actorId: active.id,
        territoryId: CLASSIC_BOARD_INDEX.board.territories.find(
          (t) => base.territories[t.id].ownerId === other.id
        )!.id,
        amount: 1,
      },
      new SeededRng(1)
    );
    expect(notOwnerPlace.ok).toBe(false);

    const noOccupy = applyCommand(
      base,
      { type: 'Occupy', actorId: active.id, amount: 1 },
      new SeededRng(1)
    );
    expect(noOccupy.ok).toBe(false);
    if (!noOccupy.ok) expect(noOccupy.error.code).toBe('NO_OCCUPATION_PENDING');

    const badTradePhase = applyCommand(
      { ...base, phase: 'attack' },
      {
        type: 'TradeCards',
        actorId: active.id,
        cardIds: [asCardId('a'), asCardId('b'), asCardId('c')],
      },
      new SeededRng(1)
    );
    expect(badTradePhase.ok).toBe(false);

    // Invalid card set (2 triangles + 1 square)
    const invalidHand: Card[] = [
      { id: asCardId('c1'), kind: 'territory', territoryId: 'brasil', shape: 'triangle' },
      { id: asCardId('c2'), kind: 'territory', territoryId: 'peru', shape: 'triangle' },
      { id: asCardId('c3'), kind: 'territory', territoryId: 'egito', shape: 'square' },
    ];
    const invalidTrade = applyCommand(
      {
        ...base,
        players: base.players.map((p, i) =>
          i === base.currentPlayerIndex ? { ...p, hand: invalidHand } : p
        ),
      },
      {
        type: 'TradeCards',
        actorId: active.id,
        cardIds: [asCardId('c1'), asCardId('c2'), asCardId('c3')],
      },
      new SeededRng(1)
    );
    expect(invalidTrade.ok).toBe(false);
    if (!invalidTrade.ok) expect(invalidTrade.error.code).toBe('INVALID_CARD_SET');

    // Attack preconditions
    const territories = { ...base.territories };
    territories.brasil = { ownerId: active.id, armies: 1, fortifiedIn: 0 };
    territories.peru = { ownerId: active.id, armies: 3, fortifiedIn: 0 };
    territories.argentina = { ownerId: other.id, armies: 3, fortifiedIn: 0 };
    territories.alasca = { ownerId: other.id, armies: 2, fortifiedIn: 0 };
    const atkBase: GameState = { ...base, round: 2, phase: 'attack', territories };

    expect(
      applyCommand(
        { ...atkBase, phase: 'fortify' },
        { type: 'Attack', actorId: active.id, from: 'peru', to: 'argentina', diceCount: 1 },
        fixedRng([6, 1])
      ).ok
    ).toBe(false);
    expect(
      applyCommand(
        atkBase,
        { type: 'Attack', actorId: active.id, from: 'argentina', to: 'peru', diceCount: 1 },
        fixedRng([6, 1])
      ).ok
    ).toBe(false);
    expect(
      applyCommand(
        atkBase,
        { type: 'Attack', actorId: active.id, from: 'peru', to: 'brasil', diceCount: 1 },
        fixedRng([6, 1])
      ).ok
    ).toBe(false);
    expect(
      applyCommand(
        atkBase,
        { type: 'Attack', actorId: active.id, from: 'peru', to: 'alasca', diceCount: 1 },
        fixedRng([6, 1])
      ).ok
    ).toBe(false);
    expect(
      applyCommand(
        atkBase,
        { type: 'Attack', actorId: active.id, from: 'brasil', to: 'argentina', diceCount: 1 },
        fixedRng([6, 1])
      ).ok
    ).toBe(false);
    expect(
      applyCommand(
        atkBase,
        { type: 'Attack', actorId: active.id, from: 'peru', to: 'argentina', diceCount: 3 },
        fixedRng([6, 1])
      ).ok
    ).toBe(false);

    // Non-conquest attack
    const nonConquest = applyCommand(
      atkBase,
      { type: 'Attack', actorId: active.id, from: 'peru', to: 'argentina', diceCount: 2 },
      fixedRng([1, 1, 6, 6])
    );
    expect(nonConquest.ok).toBe(true);
    if (nonConquest.ok) {
      expect(nonConquest.value.state.territories.peru.armies).toBe(1);
    }

    // Fortify guards
    expect(
      applyCommand(
        { ...base, round: 2, phase: 'attack' },
        { type: 'Fortify', actorId: active.id, from: 'brasil', to: 'peru', amount: 1 },
        new SeededRng(1)
      ).ok
    ).toBe(false);
    expect(
      applyCommand(
        { ...base, round: 1, phase: 'fortify' },
        { type: 'Fortify', actorId: active.id, from: 'brasil', to: 'peru', amount: 1 },
        new SeededRng(1)
      ).ok
    ).toBe(false);
    expect(
      applyCommand(
        { ...base, round: 2, phase: 'fortify', territories },
        { type: 'Fortify', actorId: active.id, from: 'brasil', to: 'peru', amount: 0 },
        new SeededRng(1)
      ).ok
    ).toBe(false);
    expect(
      applyCommand(
        { ...base, round: 2, phase: 'fortify', territories },
        { type: 'Fortify', actorId: active.id, from: 'brasil', to: 'argentina', amount: 1 },
        new SeededRng(1)
      ).ok
    ).toBe(false);

    expect(isConnectedOwnedPath('brasil', 'brasil', active.id, territories, CLASSIC_BOARD_INDEX)).toBe(false);
    expect(canFortifyRoute('brasil', 'brasil', active.id, territories, base.rules, CLASSIC_BOARD_INDEX)).toBe(false);
    expect(canFortifyRoute('brasil', 'argentina', active.id, territories, base.rules, CLASSIC_BOARD_INDEX)).toBe(false);
    expect(getTotalReinforcements({ free: 3, byContinent: { sa: 2, oc: 2 } })).toBe(7);
  });

  it('RN-51 / RN-55 / RN-60: detects lastStanding, domination, continents, and emits GameWon', () => {
    const base = makeBaseState({ victoryMode: 'domination' });
    const active = base.players[base.currentPlayerIndex]!;
    const other = base.players[1 - base.currentPlayerIndex]!;

    const territories = { ...base.territories };
    for (const t of CLASSIC_BOARD_INDEX.board.territories) {
      territories[t.id] = { ownerId: active.id, armies: 2, fortifiedIn: 0 };
    }
    territories.argentina = { ownerId: other.id, armies: 1, fortifiedIn: 0 };

    const preWin: GameState = {
      ...base,
      round: 2,
      phase: 'attack',
      reinforcements: { free: 0, byContinent: {} },
      territories,
    };

    const won = applyCommand(
      preWin,
      { type: 'Attack', actorId: active.id, from: 'brasil', to: 'argentina', diceCount: 1 },
      fixedRng([6, 1])
    );
    expect(won.ok).toBe(true);
    if (!won.ok) return;
    expect(won.value.state.phase).toBe('gameOver');
    expect(won.value.state.winner?.playerId).toBe(active.id);
    expect(won.value.events.some((e) => e.type === 'GameWon')).toBe(true);

    // Continents objective direct evaluation (active owns all of AS + SA, other holds alasca)
    const contTerritories = {
      ...territories,
      argentina: { ownerId: active.id, armies: 1, fortifiedIn: 0 },
      alasca: { ownerId: other.id, armies: 1, fortifiedIn: 0 },
    };
    const contState: GameState = {
      ...preWin,
      territories: contTerritories,
      players: preWin.players.map((p) =>
        p.id === active.id
          ? {
              ...p,
              objective: {
                id: asObjectiveId('cont_as_sa'),
                type: 'continents',
                continents: ['as', 'sa'],
              },
            }
          : p
      ),
    };
    expect(evaluatePlayerVictory(contState, active.id, CLASSIC_BOARD_INDEX)?.reason).toBe(
      asObjectiveId('cont_as_sa')
    );
  });
});
