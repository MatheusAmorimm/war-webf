import { describe, expect, it } from 'vitest';
import { CLASSIC_BOARD_INDEX } from '@/domain/board/classic-board';
import { applyCommand } from '@/domain/commands/apply-command';
import type { GameState } from '@/domain/model/entities';
import { asObjectiveId, asPlayerId } from '@/domain/model/ids';
import { evaluatePlayerVictory } from '@/domain/rules/objectives';
import { createGame } from '@/domain/setup/create-game';
import { SeededRng } from '@/infrastructure/rng/seeded-rng';

function makeThreePlayerState(): GameState {
  const res = createGame(
    {
      players: [
        { id: asPlayerId('p1'), name: 'Ana', color: 'blue', kind: 'human' },
        { id: asPlayerId('p2'), name: 'Beto', color: 'red', kind: 'human' },
        { id: asPlayerId('p3'), name: 'Caio', color: 'green', kind: 'human' },
      ],
    },
    new SeededRng(2)
  );
  if (!res.ok) throw new Error('Setup failed');
  return res.value.state;
}

describe('Objectives & Victory (RN-50..RN-56)', () => {
  it('RN-53: evaluates continents and continentsPlusOne objectives accurately', () => {
    const base = makeThreePlayerState();
    const p1 = base.players[0]!;
    const p2 = base.players[1]!;

    const territories = { ...base.territories };
    for (const t of CLASSIC_BOARD_INDEX.board.territories) {
      const owns = t.continent === 'eu' || t.continent === 'oc' || t.continent === 'sa';
      territories[t.id] = { ownerId: owns ? p1.id : p2.id, armies: 1, fortifiedIn: 0 };
    }

    const state: GameState = {
      ...base,
      territories,
      players: base.players.map((p) =>
        p.id === p1.id
          ? {
              ...p,
              objective: {
                id: asObjectiveId('cont_eu_oc_plus1'),
                type: 'continentsPlusOne',
                continents: ['eu', 'oc'],
              },
            }
          : p
      ),
    };

    expect(evaluatePlayerVictory(state, p1.id, CLASSIC_BOARD_INDEX)).toEqual({
      playerId: p1.id,
      reason: asObjectiveId('cont_eu_oc_plus1'),
    });
  });

  it('RN-54: evaluates 18x2 objective requiring >= 2 armies on each of 18 territories', () => {
    const base = makeThreePlayerState();
    const p1 = base.players[0]!;
    const p2 = base.players[1]!;

    const territories = { ...base.territories };
    CLASSIC_BOARD_INDEX.board.territories.forEach((t, idx) => {
      if (idx < 18) {
        territories[t.id] = { ownerId: p1.id, armies: idx === 17 ? 1 : 2, fortifiedIn: 0 };
      } else {
        territories[t.id] = { ownerId: p2.id, armies: 1, fortifiedIn: 0 };
      }
    });

    const p1Obj = {
      id: asObjectiveId('terr_18_2'),
      type: 'territories' as const,
      count: 18,
      minArmiesPerTerritory: 2,
    };

    const notYet: GameState = {
      ...base,
      territories,
      players: base.players.map((p) => (p.id === p1.id ? { ...p, objective: p1Obj } : p)),
    };
    expect(evaluatePlayerVictory(notYet, p1.id, CLASSIC_BOARD_INDEX)).toBeNull();

    const lastTid = CLASSIC_BOARD_INDEX.board.territories[17]!.id;
    const wonState: GameState = {
      ...notYet,
      territories: {
        ...notYet.territories,
        [lastTid]: { ownerId: p1.id, armies: 2, fortifiedIn: 0 },
      },
    };
    expect(evaluatePlayerVictory(wonState, p1.id, CLASSIC_BOARD_INDEX)).toEqual({
      playerId: p1.id,
      reason: asObjectiveId('terr_18_2'),
    });
  });

  it('RN-51 / RN-52: reassigns destroy objective to an unused unique objective when target is eliminated by another player and checks victory only for active player', () => {
    const base = makeThreePlayerState();
    const active = base.players[0]!;
    const target = base.players[1]!;
    const watcher = base.players[2]!;

    const territories = { ...base.territories };
    for (const t of CLASSIC_BOARD_INDEX.board.territories) {
      if (t.id === 'brasil') {
        territories[t.id] = { ownerId: active.id, armies: 5, fortifiedIn: 0 };
      } else if (t.id === 'argentina') {
        territories[t.id] = { ownerId: target.id, armies: 1, fortifiedIn: 0 };
      } else {
        territories[t.id] = { ownerId: watcher.id, armies: 1, fortifiedIn: 0 };
      }
    }

    const state: GameState = {
      ...base,
      round: 2,
      currentPlayerIndex: 0,
      phase: 'attack',
      reinforcements: { free: 0, byContinent: {} },
      territories,
      players: base.players.map((p) => {
        if (p.id === watcher.id) {
          return {
            ...p,
            objective: {
              id: asObjectiveId(`destroy_${target.color}`),
              type: 'destroy',
              targetColor: target.color,
              convertedTo24: false,
            },
          };
        }
        return {
          ...p,
          objective: {
            id: asObjectiveId('terr_24'),
            type: 'territories',
            count: 24,
            minArmiesPerTerritory: 1,
          },
        };
      }),
    };

    const rolls = [6, 5, 4, 1];
    let idx = 0;
    const res = applyCommand(
      state,
      { type: 'Attack', actorId: active.id, from: 'brasil', to: 'argentina', diceCount: 3 },
      {
        nextInt: () => rolls[idx++ % rolls.length]!,
        shuffle: <T>(x: readonly T[]) => [...x],
      }
    );
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const nextWatcher = res.value.state.players.find((p) => p.id === watcher.id)!;
    expect(nextWatcher.objective?.id).not.toBe(asObjectiveId(`destroy_${target.color}`));
    expect(nextWatcher.objective?.id).not.toBe(asObjectiveId('terr_24'));
    if (nextWatcher.objective?.type === 'destroy') {
      expect(nextWatcher.objective.convertedTo24).toBe(false);
      expect(nextWatcher.objective.targetColor).not.toBe(watcher.color);
      expect(nextWatcher.objective.targetColor).not.toBe(target.color);
    }

    const convertedEvent = res.value.events.find((e) => e.type === 'ObjectiveConverted');
    expect(convertedEvent).toBeDefined();
    if (convertedEvent?.type === 'ObjectiveConverted') {
      expect(convertedEvent.newObjectiveId).toBe(nextWatcher.objective?.id);
      expect(convertedEvent.reason).toBe('eliminatedByOther');
    }

    // Active player's turn: watcher cannot win on active player's turn (RN-51).
    expect(res.value.state.winner).toBeNull();
  });
});
