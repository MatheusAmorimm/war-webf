import { describe, expect, it } from 'vitest';
import { applyCommand } from '@/domain/commands/apply-command';
import type { Card, GameState } from '@/domain/model/entities';
import { asCardId, asPlayerId } from '@/domain/model/ids';
import { drawCard, getNextTradeBonus, getUpcomingTradeBonuses, isValidCardSet } from '@/domain/rules/cards';
import { createGame } from '@/domain/setup/create-game';
import { SeededRng } from '@/infrastructure/rng/seeded-rng';

function makeGame(): GameState {
  const res = createGame(
    {
      players: [
        { id: asPlayerId('p1'), name: 'Ana', color: 'blue', kind: 'human' },
        { id: asPlayerId('p2'), name: 'Beto', color: 'red', kind: 'human' },
      ],
    },
    new SeededRng(5)
  );
  if (!res.ok) throw new Error('Setup failed');
  return res.value.state;
}

describe('Cards (RN-20..RN-27, SEC-06)', () => {
  it('RN-21: validates equal shapes, all distinct shapes, and wildcards', () => {
    const t: Card = { id: asCardId('c1'), kind: 'territory', territoryId: 'brasil', shape: 'triangle' };
    const t2: Card = { id: asCardId('c2'), kind: 'territory', territoryId: 'peru', shape: 'triangle' };
    const t3: Card = { id: asCardId('c3'), kind: 'territory', territoryId: 'argentina', shape: 'triangle' };
    const s: Card = { id: asCardId('c4'), kind: 'territory', territoryId: 'egito', shape: 'square' };
    const c: Card = { id: asCardId('c5'), kind: 'territory', territoryId: 'china', shape: 'circle' };
    const w: Card = { id: asCardId('w1'), kind: 'wild' };

    expect(isValidCardSet([t, t2, t3])).toBe(true);
    expect(isValidCardSet([t, s, c])).toBe(true);
    expect(isValidCardSet([t, t2, w])).toBe(true);
    expect(isValidCardSet([t, s, w])).toBe(true);
    expect(isValidCardSet([t, t2, s])).toBe(false);
    expect(isValidCardSet([t, s])).toBe(false);
  });

  it('RN-23: computes global trade progression and upcoming 5 bonuses accurately', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7, 8].map(getNextTradeBonus)).toEqual([
      4, 6, 8, 10, 12, 15, 20, 25, 30,
    ]);
    expect(getUpcomingTradeBonuses(0, 5)).toEqual([4, 6, 8, 10, 12]);
    expect(getUpcomingTradeBonuses(3, 5)).toEqual([10, 12, 15, 20, 25]);
  });

  it('RN-24 / RN-25 / RN-27 / SEC-06: trades by CardId, adds +2 on owned territories, sends to discard, blocks placing with 5+ cards', () => {
    const base = makeGame();
    const active = base.players[base.currentPlayerIndex]!;
    const other = base.players[1 - base.currentPlayerIndex]!;

    const territories = { ...base.territories };
    territories.brasil = { ownerId: active.id, armies: 1, fortifiedIn: 0 };
    territories.peru = { ownerId: other.id, armies: 1, fortifiedIn: 0 };

    const hand: Card[] = [
      { id: asCardId('c_brasil'), kind: 'territory', territoryId: 'brasil', shape: 'triangle' },
      { id: asCardId('c_peru'), kind: 'territory', territoryId: 'peru', shape: 'triangle' },
      { id: asCardId('c_wild'), kind: 'wild' },
      { id: asCardId('c_egito'), kind: 'territory', territoryId: 'egito', shape: 'square' },
      { id: asCardId('c_china'), kind: 'territory', territoryId: 'china', shape: 'circle' },
    ];

    const state: GameState = {
      ...base,
      territories,
      players: base.players.map((p, i) => (i === base.currentPlayerIndex ? { ...p, hand } : p)),
      discard: [],
      reinforcements: { free: 3, byContinent: {} },
    };

    // RN-25: Cannot place armies or end phase while holding 5+ cards.
    const blockedPlace = applyCommand(
      state,
      { type: 'PlaceArmies', actorId: active.id, territoryId: 'brasil', amount: 1 },
      new SeededRng(1)
    );
    expect(blockedPlace.ok).toBe(false);
    if (!blockedPlace.ok) expect(blockedPlace.error.code).toBe('MUST_TRADE_CARDS');

    // SEC-06: Duplicate or missing card IDs rejected.
    const dupCard = applyCommand(
      state,
      {
        type: 'TradeCards',
        actorId: active.id,
        cardIds: [asCardId('c_brasil'), asCardId('c_brasil'), asCardId('c_wild')],
      },
      new SeededRng(1)
    );
    expect(dupCard.ok).toBe(false);

    const missingCard = applyCommand(
      state,
      {
        type: 'TradeCards',
        actorId: active.id,
        cardIds: [asCardId('c_brasil'), asCardId('c_peru'), asCardId('nope')],
      },
      new SeededRng(1)
    );
    expect(missingCard.ok).toBe(false);
    if (!missingCard.ok) expect(missingCard.error.code).toBe('CARD_NOT_IN_HAND');

    const tradeRes = applyCommand(
      state,
      {
        type: 'TradeCards',
        actorId: active.id,
        cardIds: [asCardId('c_brasil'), asCardId('c_peru'), asCardId('c_wild')],
      },
      new SeededRng(1)
    );
    expect(tradeRes.ok).toBe(true);
    if (!tradeRes.ok) return;

    const next = tradeRes.value.state;
    expect(next.tradeCount).toBe(1);
    expect(next.reinforcements.free).toBe(7); // 3 + 4
    expect(next.territories.brasil.armies).toBe(3); // 1 + 2 bonus
    expect(next.territories.peru.armies).toBe(1); // not owned
    expect(next.discard).toHaveLength(3); // RN-27: moved to discard, not deck top
    expect(next.deck).toHaveLength(base.deck.length);
  });

  it('RN-27: reshuffles discard pile into deck when deck runs empty', () => {
    const discard: Card[] = [
      { id: asCardId('d1'), kind: 'territory', territoryId: 'brasil', shape: 'circle' },
      { id: asCardId('d2'), kind: 'wild' },
    ];
    const drawn = drawCard([], discard, new SeededRng(12));
    expect(drawn.reshuffled).toBe(true);
    expect(drawn.card).not.toBeNull();
    expect(drawn.deck).toHaveLength(1);
    expect(drawn.discard).toHaveLength(0);
  });
});

