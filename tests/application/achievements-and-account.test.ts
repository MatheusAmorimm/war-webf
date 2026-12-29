import { describe, expect, it } from 'vitest';
import {
  ACHIEVEMENT_CATALOG,
  evaluateUnlockedAchievements,
  type AchievementId,
} from '@/application/account/achievements';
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
    expect(store.getAchievements().length).toBe(result.newlyUnlocked.length);
  });
});

