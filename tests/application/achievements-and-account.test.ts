import { describe, expect, it } from 'vitest';
import {
  ACHIEVEMENT_CATALOG,
  evaluateUnlockedAchievements,
  type AchievementId,
} from '@/application/account/achievements';
import { computePlayerCareerStats } from '@/application/account/player-stats';
import { LocalAccountStore } from '@/infrastructure/account/local-account-store';
import { MemoryStorage } from '@/infrastructure/storage/memory-storage';

describe('Achievements & LocalAccountStore', () => {
  it('contains 12 unique achievements and unlocks matching milestones without duplicates', () => {
    const ids = new Set(ACHIEVEMENT_CATALOG.map((a) => a.id));
    expect(ids.size).toBe(12);

    const firstUnlock = evaluateUnlockedAchievements(
      {
        mode: 'online',
        victoryMode: 'domination',
        rounds: 7,
        won: true,
        empireColor: 'blue',
        battles: 22,
        conquests: 11,
        eliminations: 1,
        cardsTraded: 3,
      },
      [
        { won: true, empireColor: 'red' },
        { won: true, empireColor: 'green' },
        { won: false, empireColor: 'yellow' },
        { won: false, empireColor: 'orange' },
      ],
      new Set<AchievementId>()
    );

    expect(firstUnlock).toEqual(
      expect.arrayContaining([
        'first_blood',
        'first_victory',
        'domination_king',
        'conqueror_10',
        'warmonger_20',
        'eliminator',
        'card_master',
        'veteran_5',
        'blitz_win',
        'empire_collector',
        'social_general',
      ])
    );

    // Passing alreadyUnlocked must prevent duplicate unlocks.
    const repeat = evaluateUnlockedAchievements(
      {
        mode: 'online',
        victoryMode: 'objective',
        rounds: 6,
        won: true,
        empireColor: 'blue',
        battles: 25,
        conquests: 12,
        eliminations: 2,
        cardsTraded: 4,
      },
      [],
      new Set<AchievementId>(firstUnlock)
    );
    expect(repeat).toEqual(['secret_agent']);
  });

  it('persists guest match history and achievements in StoragePort', () => {
    const store = new LocalAccountStore(new MemoryStorage());
    const result = store.recordMatch({
      roomCode: 'LOC123',
      mode: 'local',
      victoryMode: 'objective',
      winnerName: 'Ana',
      winnerColor: 'blue',
      rounds: 8,
      durationSec: 240,
      participants: [
        {
          seatName: 'Ana',
          empireColor: 'blue',
          isBot: false,
          isWinner: true,
          isSelf: true,
          battles: 12,
          conquests: 6,
          eliminations: 1,
          cardsTraded: 1,
          armiesLostAttacking: 5,
          armiesInflicted: 14,
        },
        {
          seatName: 'Bot',
          empireColor: 'red',
          isBot: true,
          isWinner: false,
          isSelf: false,
          battles: 4,
          conquests: 1,
          eliminations: 0,
          cardsTraded: 0,
          armiesLostAttacking: 4,
          armiesInflicted: 3,
        },
      ],
    });

    expect(result.newlyUnlocked).toEqual(
      expect.arrayContaining(['first_blood', 'first_victory', 'secret_agent', 'eliminator', 'blitz_win'])
    );
    expect(store.getHistory()).toHaveLength(1);
    expect(store.getHistory()[0]?.selfWon).toBe(true);
    expect(store.getHistory()[0]?.armiesLostAttacking).toBe(5);
    expect(store.getHistory()[0]?.armiesInflicted).toBe(14);
    expect(store.getAchievements().length).toBe(result.newlyUnlocked.length);
  });

  it('computes player career stats accurately for empty and populated match histories', () => {
    expect(computePlayerCareerStats([])).toEqual({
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
    });

    const stats = computePlayerCareerStats([
      {
        id: 'm1',
        roomCode: 'AAA1',
        mode: 'online',
        victoryMode: 'objective',
        winnerName: 'Ana',
        winnerColor: 'blue',
        selfWon: true,
        selfEmpireColor: 'blue',
        rounds: 10,
        durationSec: 300,
        battles: 15,
        conquests: 7,
        eliminations: 1,
        cardsTraded: 2,
        armiesLostAttacking: 6,
        armiesInflicted: 18,
        endedAt: '2026-12-30T00:00:00Z',
      },
      {
        id: 'm2',
        roomCode: 'BBB2',
        mode: 'local',
        victoryMode: 'domination',
        winnerName: 'Bot',
        winnerColor: 'red',
        selfWon: false,
        selfEmpireColor: 'blue',
        rounds: 8,
        durationSec: 200,
        battles: 11,
        conquests: 4,
        eliminations: 0,
        cardsTraded: 1,
        armiesLostAttacking: 9,
        armiesInflicted: 10,
        endedAt: '2026-12-29T00:00:00Z',
      },
      {
        id: 'm3',
        roomCode: 'CCC3',
        mode: 'online',
        victoryMode: 'objective',
        winnerName: 'Ana',
        winnerColor: 'green',
        selfWon: true,
        selfEmpireColor: 'green',
        rounds: 7,
        durationSec: 180,
        battles: 9,
        conquests: 5,
        eliminations: 2,
        cardsTraded: 3,
        armiesLostAttacking: 4,
        armiesInflicted: 12,
        endedAt: '2026-12-28T00:00:00Z',
      },
    ]);

    expect(stats).toEqual({
      totalMatches: 3,
      wins: 2,
      losses: 1,
      winRate: 67,
      totalBattles: 35,
      totalConquests: 16,
      totalEliminations: 3,
      totalCardsTraded: 6,
      totalArmiesInflicted: 40,
      totalArmiesLostAttacking: 19,
      avgRounds: 8.3,
      totalDurationSec: 680,
      favoriteEmpireColor: 'blue',
    });
  });
});

