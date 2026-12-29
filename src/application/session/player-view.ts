import type { DomainEvent } from '@/domain/events/domain-event';
import type { GameState } from '@/domain/model/entities';
import type { PlayerId } from '@/domain/model/ids';
import type { PlayerPublicView, PlayerView, VisibleEvent } from '@/application/protocol/messages';

export type ViewerId = PlayerId | 'spectator';

// RN-80..RN-82, RN-56: Build a secret-safe projection for a specific viewer (or spectator).
export function toPlayerView(
  state: GameState,
  viewer: ViewerId,
  turnDeadlineAt: number | null = null,
  turnRemainingMs: number | null = null
): PlayerView {
  const revealAll = state.winner !== null;

  const players: PlayerPublicView[] = state.players.map((player) => {
    const canSeeSecrets = revealAll || (viewer !== 'spectator' && player.id === viewer);
    return {
      id: player.id,
      name: player.name,
      color: player.color,
      kind: player.kind,
      alive: player.alive,
      surrendered: Boolean(player.surrendered),
      eliminatedBy: player.eliminatedBy,
      handCount: player.hand.length,
      hand: canSeeSecrets ? [...player.hand] : null,
      objective: canSeeSecrets ? player.objective : null,
    };
  });

  return {
    version: state.version,
    rules: state.rules,
    boardId: state.boardId,
    players,
    territories: state.territories,
    deckCount: state.deck.length,
    discardCount: state.discard.length,
    tradeCount: state.tradeCount,
    round: state.round,
    currentPlayerIndex: state.currentPlayerIndex,
    phase: state.phase,
    reinforcements: state.reinforcements,
    reinforceHistory: state.reinforceHistory,
    conqueredThisTurn: state.conqueredThisTurn,
    pendingOccupation: state.pendingOccupation,
    winner: state.winner,
    turnDeadlineAt,
    turnRemainingMs,
  };
}

// RN-80..RN-82: Strip private card draws and objective conversions belonging to other players.
export function filterEventsForViewer(
  events: readonly DomainEvent[],
  viewer: ViewerId,
  revealAll: boolean
): VisibleEvent[] {
  const visible: VisibleEvent[] = [];

  for (const event of events) {
    if (event.type === 'CardDrawn') {
      const canSee = revealAll || (viewer !== 'spectator' && event.playerId === viewer);
      if (canSee) {
        visible.push(event);
      } else {
        visible.push({
          type: 'CardDrawnHidden',
          playerId: event.playerId,
          count: 1,
        });
      }
      continue;
    }

    if (event.type === 'ObjectiveConverted') {
      const canSee = revealAll || (viewer !== 'spectator' && event.playerId === viewer);
      if (canSee) {
        visible.push(event);
      }
      continue;
    }

    visible.push(event);
  }

  return visible;
}

