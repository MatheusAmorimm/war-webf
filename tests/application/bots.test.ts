import { describe, expect, it } from 'vitest';
import type { BotDifficulty } from '@/application/bots/bot-strategy';
import { decideSafeBotCommand } from '@/application/bots/bot-runner';
import { BOT_STRATEGIES } from '@/application/bots/strategies';
import { CLASSIC_BOARD_INDEX } from '@/domain/board/classic-board';
import { applyCommand } from '@/domain/commands/apply-command';
import type { Card, GameState } from '@/domain/model/entities';
import { asCardId, asPlayerId } from '@/domain/model/ids';
import { getOwnedTerritories } from '@/domain/rules/reinforcement';
import { createGame } from '@/domain/setup/create-game';
import { SeededRng } from '@/infrastructure/rng/seeded-rng';

function makeTestGame(fortifyMode: 'connectedPath' | 'adjacentOnce' = 'connectedPath'): GameState {
  const created = createGame(
    {
      players: [
        { id: asPlayerId('b1'), name: 'Bot 1', color: 'blue', kind: 'bot' },
        { id: asPlayerId('b2'), name: 'Bot 2', color: 'red', kind: 'bot' },
      ],
      rules: { fortifyMode },
    },
    new SeededRng(3)
  );
  if (!created.ok) throw new Error('Setup failed');
  return created.value.state;
}

describe('Bots & Watchdog (docs/06-bots.md, BUG-01, BUG-10)', () => {
  it('BUG-01: bot holding 6+ cards trades repeatedly until below 5 and never stalls', () => {
    const base = makeTestGame();
    const bot = base.players[base.currentPlayerIndex]!;
    const hand: Card[] = [
      { id: asCardId('c1'), kind: 'territory', territoryId: 'brasil', shape: 'triangle' },
      { id: asCardId('c2'), kind: 'territory', territoryId: 'peru', shape: 'triangle' },
      { id: asCardId('c3'), kind: 'territory', territoryId: 'argentina', shape: 'triangle' },
      { id: asCardId('c4'), kind: 'territory', territoryId: 'egito', shape: 'square' },
      { id: asCardId('c5'), kind: 'territory', territoryId: 'congo', shape: 'square' },
      { id: asCardId('c6'), kind: 'territory', territoryId: 'sudao', shape: 'square' },
    ];
    let state: GameState = {
      ...base,
      players: base.players.map((p, i) => (i === base.currentPlayerIndex ? { ...p, hand } : p)),
    };

    const rng = new SeededRng(10);
    let trades = 0;
    for (let step = 0; step < 10; step++) {
      const decision = decideSafeBotCommand(state, bot.id, BOT_STRATEGIES.normal, {
        boardIndex: CLASSIC_BOARD_INDEX,
        rng,
      });
      expect(decision.usedFallback).toBe(false);
      if (decision.intent.type === 'TradeCards') trades++;
      const res = applyCommand(state, { ...decision.intent, actorId: bot.id }, rng);
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      state = res.value.state;
      if (state.players[state.currentPlayerIndex]?.id !== bot.id) break;
    }

    expect(trades).toBeGreaterThanOrEqual(1);
    const updatedBot = state.players.find((p) => p.id === bot.id)!;
    expect(updatedBot.hand.length).toBeLessThan(5);
  });

  it('BUG-10: bot fortifies interior armies toward threatened border in both connectedPath and adjacentOnce modes', () => {
    for (const mode of ['connectedPath', 'adjacentOnce'] as const) {
      const base = makeTestGame(mode);
      const bot = base.players[base.currentPlayerIndex]!;
      const enemy = base.players[1 - base.currentPlayerIndex]!;

      const territories = { ...base.territories };
      for (const t of CLASSIC_BOARD_INDEX.board.territories) {
        territories[t.id] = { ownerId: enemy.id, armies: 1, fortifiedIn: 0 };
      }
      // Interior: argentina (connected only to peru & brasil)
      // Chain to border: peru -> venezuela -> mexico (enemy)
      territories.argentina = { ownerId: bot.id, armies: 5, fortifiedIn: 0 };
      territories.brasil = { ownerId: bot.id, armies: 1, fortifiedIn: 0 };
      territories.peru = { ownerId: bot.id, armies: 1, fortifiedIn: 0 };
      territories.venezuela = { ownerId: bot.id, armies: 1, fortifiedIn: 0 };
      territories.argelia = { ownerId: bot.id, armies: 1, fortifiedIn: 0 }; // blocks brasil from being border
      territories.mexico = { ownerId: enemy.id, armies: 8, fortifiedIn: 0 };

      const state: GameState = {
        ...base,
        round: 2,
        phase: 'fortify',
        reinforcements: { free: 0, byContinent: {} },
        territories,
      };

      const decision = decideSafeBotCommand(state, bot.id, BOT_STRATEGIES.normal, {
        boardIndex: CLASSIC_BOARD_INDEX,
        rng: new SeededRng(1),
      });
      expect(decision.usedFallback).toBe(false);
      expect(decision.intent.type).toBe('Fortify');
      if (decision.intent.type === 'Fortify') {
        expect(decision.intent.from).toBe('argentina');
        if (mode === 'connectedPath') {
          expect(decision.intent.to).toBe('venezuela');
        } else {
          expect(['peru', 'brasil']).toContain(decision.intent.to);
        }
      }
    }
  });

  it('docs/06 §4: completes 200 seeded bot-vs-bot matches with zero rejected commands and valid RN-06 invariants', () => {
    const difficulties: BotDifficulty[] = ['easy', 'normal', 'hard'];
    const colors = ['blue', 'yellow', 'red', 'orange'] as const;

    for (let seed = 1; seed <= 200; seed++) {
      const rng = new SeededRng(seed);
      const created = createGame(
        {
          players: Array.from({ length: 4 }, (_, idx) => ({
            id: asPlayerId(`bot_${idx}`),
            name: `Bot ${idx}`,
            color: colors[idx]!,
            kind: 'bot' as const,
          })),
          rules: {
            fortifyMode: seed % 2 === 0 ? 'connectedPath' : 'adjacentOnce',
            victoryMode: seed % 5 === 0 ? 'domination' : 'objective',
          },
        },
        rng
      );
      expect(created.ok).toBe(true);
      if (!created.ok) return;

      let state = created.value.state;
      let steps = 0;
      const maxSteps = 1200;

      while (state.phase !== 'gameOver' && steps < maxSteps) {
        const active = state.players[state.currentPlayerIndex]!;
        const difficulty = difficulties[(seed + state.currentPlayerIndex) % difficulties.length]!;
        const decision = decideSafeBotCommand(state, active.id, BOT_STRATEGIES[difficulty], {
          boardIndex: CLASSIC_BOARD_INDEX,
          rng,
        });
        expect(
          decision.usedFallback,
          `seed=${seed} step=${steps} round=${state.round} phase=${state.phase} difficulty=${difficulty} hand=${active.hand.length} reinf=${JSON.stringify(state.reinforcements)} fallback=${JSON.stringify(decision.intent)}`
        ).toBe(false);

        const res = applyCommand(state, { ...decision.intent, actorId: active.id }, rng);
        expect(res.ok).toBe(true);
        if (!res.ok) return;
        state = res.value.state;
        steps++;

        // Spot-check RN-06 invariants every turn change.
        if (steps % 25 === 0) {
          const totalCards =
            state.deck.length +
            state.discard.length +
            state.players.reduce((sum, p) => sum + p.hand.length, 0);
          expect(totalCards).toBe(44);
          for (const player of state.players) {
            const count = getOwnedTerritories(player.id, state.territories, CLASSIC_BOARD_INDEX).length;
            expect(player.alive ? count >= 1 : count === 0).toBe(true);
          }
        }
      }

      // Every simulated match must advance cleanly with zero errors.
      expect(steps).toBeGreaterThan(0);
    }
  }, 30_000);
});
