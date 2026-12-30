import type { MatchHistoryEntry } from '@/application/ports/account-port';
import type { ArmyColor } from '@/domain/model/rules';

export interface PlayerCareerStats {
  readonly totalMatches: number;
  readonly wins: number;
  readonly losses: number;
  readonly winRate: number;
  readonly totalBattles: number;
  readonly totalConquests: number;
  readonly totalEliminations: number;
  readonly totalCardsTraded: number;
  readonly totalArmiesInflicted: number;
  readonly totalArmiesLostAttacking: number;
  readonly avgRounds: number;
  readonly totalDurationSec: number;
  readonly favoriteEmpireColor: ArmyColor | null;
}

// Pure aggregator for player career statistics derived from recorded match history.
export function computePlayerCareerStats(
  history: readonly MatchHistoryEntry[]
): PlayerCareerStats {
  const totalMatches = history.length;
  if (totalMatches === 0) {
    return {
      totalMatches: 0,
      wins: 0,
      losses: 0,
      winRate: 0,
      totalBattles: 0,
      totalConquests: 0,
      totalEliminations: 0,
      totalCardsTraded: 0,
      totalArmiesInflicted: 0,
      totalArmiesLostAttacking: 0,
      avgRounds: 0,
      totalDurationSec: 0,
      favoriteEmpireColor: null,
    };
  }

  let wins = 0;
  let totalBattles = 0;
  let totalConquests = 0;
  let totalEliminations = 0;
  let totalCardsTraded = 0;
  let totalArmiesInflicted = 0;
  let totalArmiesLostAttacking = 0;
  let totalRounds = 0;
  let totalDurationSec = 0;
  const empireCounts = new Map<ArmyColor, number>();

  for (const item of history) {
    if (item.selfWon) wins += 1;
    totalBattles += item.battles;
    totalConquests += item.conquests;
    totalEliminations += item.eliminations;
    totalCardsTraded += item.cardsTraded;
    totalArmiesInflicted += item.armiesInflicted ?? 0;
    totalArmiesLostAttacking += item.armiesLostAttacking ?? 0;
    totalRounds += item.rounds;
    totalDurationSec += item.durationSec;
    empireCounts.set(item.selfEmpireColor, (empireCounts.get(item.selfEmpireColor) ?? 0) + 1);
  }

  let favoriteEmpireColor: ArmyColor | null = null;
  let maxCount = 0;
  for (const [color, count] of empireCounts.entries()) {
    if (count > maxCount) {
      maxCount = count;
      favoriteEmpireColor = color;
    }
  }

  return {
    totalMatches,
    wins,
    losses: totalMatches - wins,
    winRate: Math.round((wins / totalMatches) * 100),
    totalBattles,
    totalConquests,
    totalEliminations,
    totalCardsTraded,
    totalArmiesInflicted,
    totalArmiesLostAttacking,
    avgRounds: Math.round((totalRounds / totalMatches) * 10) / 10,
    totalDurationSec,
    favoriteEmpireColor,
  };
}

