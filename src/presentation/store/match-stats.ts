import type { VisibleEvent } from '@/application/protocol/messages';
import type { PlayerId } from '@/domain/model/ids';

export interface PlayerMatchStats {
  battles: number;
  conquests: number;
  eliminations: number;
  cardsTraded: number;
  armiesLostAttacking: number;
  armiesInflicted: number;
}

export type MatchStatsMap = Map<PlayerId, PlayerMatchStats>;

export function createEmptyMatchStats(): MatchStatsMap {
  return new Map();
}

function ensureEntry(stats: MatchStatsMap, playerId: PlayerId): PlayerMatchStats {
  let entry = stats.get(playerId);
  if (!entry) {
    entry = {
      battles: 0,
      conquests: 0,
      eliminations: 0,
      cardsTraded: 0,
      armiesLostAttacking: 0,
      armiesInflicted: 0,
    };
    stats.set(playerId, entry);
  }
  return entry;
}

export function accumulateMatchStats(stats: MatchStatsMap, events: readonly VisibleEvent[]): void {
  for (const event of events) {
    if (event.type === 'AttackResolved') {
      const entry = ensureEntry(stats, event.playerId);
      entry.battles++;
      entry.armiesLostAttacking += event.attackerLosses;
      entry.armiesInflicted += event.defenderLosses;
    } else if (event.type === 'TerritoryConquered') {
      ensureEntry(stats, event.playerId).conquests++;
    } else if (event.type === 'PlayerEliminated') {
      ensureEntry(stats, event.byPlayerId).eliminations++;
    } else if (event.type === 'CardsTraded') {
      ensureEntry(stats, event.playerId).cardsTraded++;
    }
  }
}

