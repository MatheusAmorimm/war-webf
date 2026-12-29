import { describe, expect, it } from 'vitest';
import { filterEventsForViewer, toPlayerView } from '@/application/session/player-view';
import type { DomainEvent } from '@/domain/events/domain-event';
import type { Card, GameState } from '@/domain/model/entities';
import { asCardId, asObjectiveId, asPlayerId } from '@/domain/model/ids';
import { createGame } from '@/domain/setup/create-game';
import { SeededRng } from '@/infrastructure/rng/seeded-rng';

function makeStateWithSecrets(): GameState {
  const created = createGame(
    {
      players: [
        { id: asPlayerId('p1'), name: 'Ana', color: 'blue', kind: 'human' },
        { id: asPlayerId('p2'), name: 'Beto', color: 'red', kind: 'human' },
        { id: asPlayerId('p3'), name: 'Caio', color: 'green', kind: 'human' },
      ],
    },
    new SeededRng(21)
  );
  if (!created.ok) throw new Error('Setup failed');
  const base = created.value.state;

  const secretCardP1: Card = {
    id: asCardId('secret_card_p1'),
    kind: 'territory',
    territoryId: 'japao',
    shape: 'circle',
  };
  const secretCardP2: Card = {
    id: asCardId('secret_card_p2'),
    kind: 'territory',
    territoryId: 'alemanha',
    shape: 'square',
  };

  return {
    ...base,
    players: base.players.map((p, idx) => {
      if (idx === 0) {
        return {
          ...p,
          hand: [secretCardP1],
          objective: {
            id: asObjectiveId('secret_obj_p1'),
            type: 'territories',
            count: 24,
            minArmiesPerTerritory: 1,
          },
        };
      }
      if (idx === 1) {
        return {
          ...p,
          hand: [secretCardP2],
          objective: {
            id: asObjectiveId('secret_obj_p2'),
            type: 'continents',
            continents: ['as', 'sa'],
          },
        };
      }
      return p;
    }),
  };
}

describe('PlayerView secret isolation (RN-80..RN-82, RN-56)', () => {
  it('never leaks other players hands, objectives, deck, or discard in serialized JSON', () => {
    const state = makeStateWithSecrets();
    const p1 = state.players[0]!;
    const p2 = state.players[1]!;

    const viewForP1 = toPlayerView(state, p1.id);
    const jsonForP1 = JSON.stringify(viewForP1);
    expect(jsonForP1).toContain('secret_card_p1');
    expect(jsonForP1).toContain('secret_obj_p1');
    expect(jsonForP1).not.toContain('secret_card_p2');
    expect(jsonForP1).not.toContain('secret_obj_p2');
    expect(jsonForP1).not.toContain('"deck":');
    expect(jsonForP1).not.toContain('"discard":');
    expect(viewForP1.players[1]?.hand).toBeNull();
    expect(viewForP1.players[1]?.handCount).toBe(1);
    expect(viewForP1.deckCount).toBe(state.deck.length);

    const viewForSpectator = toPlayerView(state, 'spectator');
    const jsonForSpectator = JSON.stringify(viewForSpectator);
    expect(jsonForSpectator).not.toContain('secret_card_p1');
    expect(jsonForSpectator).not.toContain('secret_card_p2');
    expect(jsonForSpectator).not.toContain('secret_obj_p1');
    expect(jsonForSpectator).not.toContain('secret_obj_p2');

    // RN-56: Reveals everything after game ends.
    const endedState: GameState = {
      ...state,
      phase: 'gameOver',
      winner: { playerId: p2.id, reason: asObjectiveId('secret_obj_p2') },
    };
    const endJson = JSON.stringify(toPlayerView(endedState, 'spectator'));
    expect(endJson).toContain('secret_card_p1');
    expect(endJson).toContain('secret_card_p2');
    expect(endJson).toContain('secret_obj_p1');
    expect(endJson).toContain('secret_obj_p2');
  });

  it('filters CardDrawn and ObjectiveConverted events strictly per viewer', () => {
    const p1 = asPlayerId('p1');
    const p2 = asPlayerId('p2');
    const events: DomainEvent[] = [
      {
        type: 'CardDrawn',
        playerId: p1,
        card: { id: asCardId('secret_draw'), kind: 'territory', territoryId: 'brasil', shape: 'triangle' },
      },
      {
        type: 'ObjectiveConverted',
        playerId: p1,
        objectiveId: asObjectiveId('destroy_blue'),
        reason: 'eliminatedByOther',
      },
    ];

    const forP1 = filterEventsForViewer(events, p1, false);
    expect(forP1).toHaveLength(2);
    expect(forP1[0]?.type).toBe('CardDrawn');

    const forP2 = filterEventsForViewer(events, p2, false);
    expect(forP2).toHaveLength(1);
    expect(forP2[0]).toEqual({ type: 'CardDrawnHidden', playerId: p1, count: 1 });
    expect(JSON.stringify(forP2)).not.toContain('secret_draw');
  });
});

