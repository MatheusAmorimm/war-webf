import { describe, expect, it } from 'vitest';
import { applyCommand } from '@/domain/commands/apply-command';
import type { GameState } from '@/domain/model/entities';
import { asCardId, asPlayerId } from '@/domain/model/ids';
import type { RngPort } from '@/domain/ports';
import { resolveDiceRoll } from '@/domain/rules/combat';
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

function makeAttackState(round = 2, occupationMax: 'diceUsed' | 'allButOne' = 'diceUsed'): GameState {
  const res = createGame(
    {
      players: [
        { id: asPlayerId('p1'), name: 'Ana', color: 'blue', kind: 'human' },
        { id: asPlayerId('p2'), name: 'Beto', color: 'red', kind: 'human' },
        { id: asPlayerId('p3'), name: 'Caio', color: 'green', kind: 'human' },
      ],
      rules: { occupationMax },
    },
    new SeededRng(1)
  );
  if (!res.ok) throw new Error('Setup failed');
  const base = res.value.state;
  const active = base.players[base.currentPlayerIndex]!;
  const other = base.players[(base.currentPlayerIndex + 1) % 3]!;
  const third = base.players[(base.currentPlayerIndex + 2) % 3]!;

  const territories = { ...base.territories };
  territories.brasil = { ownerId: active.id, armies: 8, fortifiedIn: 0 };
  territories.argentina = { ownerId: other.id, armies: 1, fortifiedIn: 0 };
  territories.peru = { ownerId: third.id, armies: 3, fortifiedIn: 0 };

  return {
    ...base,
    round,
    phase: 'attack',
    reinforcements: { free: 0, byContinent: {} },
    territories,
  };
}

describe('Combat & Occupation (RN-11, RN-28, RN-30..RN-36)', () => {
  it('RN-11: blocks attacking during round 1', () => {
    const state = makeAttackState(1);
    const active = state.players[state.currentPlayerIndex]!;
    const res = applyCommand(
      state,
      { type: 'Attack', actorId: active.id, from: 'brasil', to: 'argentina', diceCount: 3 },
      fixedRng([6, 6, 6, 1])
    );
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe('FIRST_ROUND_RESTRICTED');
  });

  it('RN-33: compares sorted dice pairs and ties favor defense', () => {
    const tie = resolveDiceRoll(2, 2, fixedRng([5, 3, 5, 3]));
    expect(tie.attackerLosses).toBe(2);
    expect(tie.defenderLosses).toBe(0);

    const split = resolveDiceRoll(3, 2, fixedRng([6, 4, 2, 5, 4]));
    expect(split.attackerRolls).toEqual([6, 4, 2]);
    expect(split.defenderRolls).toEqual([5, 4]);
    expect(split.attackerLosses).toBe(1);
    expect(split.defenderLosses).toBe(1);
  });

  it('RN-34: limits occupation to dice used (<= 3) and blocks other commands while pending', () => {
    const state = makeAttackState(2, 'diceUsed');
    const active = state.players[state.currentPlayerIndex]!;

    const attack = applyCommand(
      state,
      { type: 'Attack', actorId: active.id, from: 'brasil', to: 'argentina', diceCount: 2 },
      fixedRng([6, 5, 1])
    );
    expect(attack.ok).toBe(true);
    if (!attack.ok) return;

    const afterAttack = attack.value.state;
    expect(afterAttack.pendingOccupation).toEqual({
      from: 'brasil',
      to: 'argentina',
      min: 1,
      max: 2,
    });

    // Cannot end phase while occupation is pending.
    const blockedEnd = applyCommand(
      afterAttack,
      { type: 'EndPhase', actorId: active.id },
      fixedRng([1])
    );
    expect(blockedEnd.ok).toBe(false);
    if (!blockedEnd.ok) expect(blockedEnd.error.code).toBe('OCCUPATION_PENDING');

    // Cannot move 3 when only 2 dice were used.
    const tooMany = applyCommand(
      afterAttack,
      { type: 'Occupy', actorId: active.id, amount: 3 },
      fixedRng([1])
    );
    expect(tooMany.ok).toBe(false);
    if (!tooMany.ok) expect(tooMany.error.code).toBe('INVALID_AMOUNT');

    const okOccupy = applyCommand(
      afterAttack,
      { type: 'Occupy', actorId: active.id, amount: 2 },
      fixedRng([1])
    );
    expect(okOccupy.ok).toBe(true);
    if (!okOccupy.ok) return;
    expect(okOccupy.value.state.pendingOccupation).toBeNull();
    expect(okOccupy.value.state.territories.brasil.armies).toBe(6);
    expect(okOccupy.value.state.territories.argentina.armies).toBe(2);
  });

  it('RN-34 (variant): allButOne occupation allows moving up to origin - 1', () => {
    const state = makeAttackState(2, 'allButOne');
    const active = state.players[state.currentPlayerIndex]!;
    const attack = applyCommand(
      state,
      { type: 'Attack', actorId: active.id, from: 'brasil', to: 'argentina', diceCount: 1 },
      fixedRng([6, 1])
    );
    expect(attack.ok).toBe(true);
    if (!attack.ok) return;
    expect(attack.value.state.pendingOccupation?.max).toBe(7);
  });

  it('RN-32: defense rolls at most the same number of dice used by the attacker (1x1, 2x2, 3x3)', () => {
    const state = makeAttackState(2);
    const active = state.players[state.currentPlayerIndex]!;
    const other = state.players[(state.currentPlayerIndex + 1) % 3]!;
    const territories = {
      ...state.territories,
      brasil: { ownerId: active.id, armies: 8, fortifiedIn: 0 },
      argentina: { ownerId: other.id, armies: 5, fortifiedIn: 0 },
    };

    const oneDie = applyCommand(
      { ...state, territories },
      { type: 'Attack', actorId: active.id, from: 'brasil', to: 'argentina', diceCount: 1 },
      fixedRng([6, 4])
    );
    expect(oneDie.ok).toBe(true);
    if (oneDie.ok) {
      const ev = oneDie.value.events.find((e) => e.type === 'AttackResolved');
      expect(ev?.attackerRolls).toHaveLength(1);
      expect(ev?.defenderRolls).toHaveLength(1);
    }

    const twoDice = applyCommand(
      { ...state, territories },
      { type: 'Attack', actorId: active.id, from: 'brasil', to: 'argentina', diceCount: 2 },
      fixedRng([6, 4, 5, 2])
    );
    expect(twoDice.ok).toBe(true);
    if (twoDice.ok) {
      const ev = twoDice.value.events.find((e) => e.type === 'AttackResolved');
      expect(ev?.attackerRolls).toHaveLength(2);
      expect(ev?.defenderRolls).toHaveLength(2);
    }
  });

  it('RN-28 / RN-55: transfers exactly 1 card to conqueror on elimination and discards the rest', () => {
    const base = makeAttackState(2);
    const active = base.players[base.currentPlayerIndex]!;
    const defender = base.players[(base.currentPlayerIndex + 1) % 3]!;
    const third = base.players[(base.currentPlayerIndex + 2) % 3]!;

    // Defender owns ONLY argentina.
    const territories = { ...base.territories };
    for (const key of Object.keys(territories) as (keyof typeof territories)[]) {
      if (key === 'brasil') {
        territories[key] = { ownerId: active.id, armies: 5, fortifiedIn: 0 };
      } else if (key === 'argentina') {
        territories[key] = { ownerId: defender.id, armies: 1, fortifiedIn: 0 };
      } else {
        territories[key] = { ownerId: third.id, armies: 1, fortifiedIn: 0 };
      }
    }

    const defenderCards = [
      { id: asCardId('d_card_1'), kind: 'wild' as const },
      { id: asCardId('d_card_2'), kind: 'wild' as const },
      { id: asCardId('d_card_3'), kind: 'wild' as const },
    ];
    const players = base.players.map((p) => {
      if (p.id === defender.id) return { ...p, hand: defenderCards };
      if (p.id === active.id) return { ...p, objective: { id: asPlayerId('t24') as never, type: 'territories' as const, count: 24, minArmiesPerTerritory: 1 } };
      return p;
    });

    const attack = applyCommand(
      { ...base, territories, players },
      { type: 'Attack', actorId: active.id, from: 'brasil', to: 'argentina', diceCount: 3 },
      fixedRng([6, 5, 4, 1, 0])
    );
    expect(attack.ok).toBe(true);
    if (!attack.ok) return;

    const nextActive = attack.value.state.players.find((p) => p.id === active.id)!;
    const nextDef = attack.value.state.players.find((p) => p.id === defender.id)!;
    expect(nextDef.alive).toBe(false);
    expect(nextDef.eliminatedBy).toBe(active.id);
    expect(nextActive.hand).toHaveLength(1);
    expect(attack.value.state.discard).toHaveLength(base.discard.length + 2);
    expect(attack.value.events.some((e) => e.type === 'PlayerEliminated')).toBe(true);
  });
});

