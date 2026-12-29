import { describe, expect, it } from 'vitest';
import type { VisibleEvent } from '@/application/protocol/messages';
import { toPlayerView } from '@/application/session/player-view';
import { asObjectiveId, asPlayerId } from '@/domain/model/ids';
import { createGame } from '@/domain/setup/create-game';
import { SeededRng } from '@/infrastructure/rng/seeded-rng';
import { describeObjective, formatEventLog } from '@/presentation/i18n/pt-BR';
import { accumulateMatchStats, createEmptyMatchStats } from '@/presentation/store/match-stats';

describe('pt-BR i18n and MatchStats (M4)', () => {
  it('describes all objective variants including converted destroy objective (RN-50, RN-52)', () => {
    expect(describeObjective({ id: asObjectiveId('dom'), type: 'domination' })).toContain('42 territórios');
    expect(
      describeObjective({
        id: asObjectiveId('c1'),
        type: 'continents',
        continents: ['as', 'sa'],
      })
    ).toContain('Ásia e América do Sul');
    expect(
      describeObjective({
        id: asObjectiveId('c2'),
        type: 'continentsPlusOne',
        continents: ['eu', 'oc'],
      })
    ).toContain('terceiro continente');
    expect(
      describeObjective({
        id: asObjectiveId('t18'),
        type: 'territories',
        count: 18,
        minArmiesPerTerritory: 2,
      })
    ).toContain('18 territórios');
    expect(
      describeObjective({
        id: asObjectiveId('d1'),
        type: 'destroy',
        targetColor: 'white',
        convertedTo24: false,
      })
    ).toContain('Branco');
    expect(
      describeObjective({
        id: asObjectiveId('d2'),
        type: 'destroy',
        targetColor: 'white',
        convertedTo24: true,
      })
    ).toContain('convertido');
  });

  it('formats visible events safely and accumulates per-player match stats', () => {
    const created = createGame(
      {
        players: [
          { id: asPlayerId('p1'), name: 'Ana', color: 'blue', kind: 'human' },
          { id: asPlayerId('p2'), name: 'Beto', color: 'red', kind: 'human' },
        ],
      },
      new SeededRng(5)
    );
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const view = toPlayerView(created.value.state, asPlayerId('p1'));
    const events: VisibleEvent[] = [
      {
        type: 'AttackResolved',
        playerId: asPlayerId('p1'),
        from: 'brasil',
        to: 'argentina',
        attackerRolls: [6, 5],
        defenderRolls: [3],
        attackerLosses: 0,
        defenderLosses: 1,
        rollIndex: 0,
      },
      {
        type: 'TerritoryConquered',
        playerId: asPlayerId('p1'),
        previousOwnerId: asPlayerId('p2'),
        from: 'brasil',
        to: 'argentina',
        minOccupation: 1,
        maxOccupation: 2,
      },
      {
        type: 'CardDrawnHidden',
        playerId: asPlayerId('p2'),
        count: 1,
      },
    ];

    expect(formatEventLog(events[0]!, view)).toContain('Brasil → Argentina');
    expect(formatEventLog(events[1]!, view)).toContain('conquistou Argentina');
    expect(formatEventLog(events[2]!, view)).toContain('recebeu 1 carta');

    expect(
      formatEventLog(
        {
          type: 'PlayerSurrendered',
          playerId: asPlayerId('p2'),
          playerColor: 'red',
          discardedCardCount: 2,
        },
        view
      )
    ).toContain('se rendeu');
    expect(
      formatEventLog(
        {
          type: 'ObjectiveConverted',
          playerId: asPlayerId('p1'),
          objectiveId: asObjectiveId('destroy_red'),
          newObjectiveId: asObjectiveId('cont_as_sa'),
          reason: 'targetSurrendered',
        },
        view
      )
    ).toContain('novo objetivo secreto exclusivo');

    const stats = createEmptyMatchStats();
    accumulateMatchStats(stats, events);
    expect(stats.get(asPlayerId('p1'))).toEqual({
      battles: 1,
      conquests: 1,
      eliminations: 0,
      cardsTraded: 0,
      armiesLostAttacking: 0,
      armiesInflicted: 1,
    });
  });
});

