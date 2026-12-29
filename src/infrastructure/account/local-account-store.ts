import {
  evaluateUnlockedAchievements,
  type AchievementId,
} from '@/application/account/achievements';
import type {
  MatchHistoryEntry,
  MatchRecordInput,
  UnlockedAchievement,
} from '@/application/ports/account-port';
import type { StoragePort } from '@/application/ports/storage-port';

const GUEST_HISTORY_KEY = 'war:guest:history';
const GUEST_ACHIEVEMENTS_KEY = 'war:guest:achievements';
const MAX_LOCAL_HISTORY = 50;

function safeParseArray<T>(raw: string | null): T[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

// Guest fallback store using StoragePort so history & achievements work even without Supabase login.
export class LocalAccountStore {
  private readonly storage: StoragePort;

  constructor(storage: StoragePort) {
    this.storage = storage;
  }

  getHistory(): MatchHistoryEntry[] {
    return safeParseArray<MatchHistoryEntry>(this.storage.getItem(GUEST_HISTORY_KEY));
  }

  getAchievements(): UnlockedAchievement[] {
    return safeParseArray<UnlockedAchievement>(this.storage.getItem(GUEST_ACHIEVEMENTS_KEY));
  }

  recordMatch(input: MatchRecordInput): {
    readonly entry: MatchHistoryEntry;
    readonly newlyUnlocked: AchievementId[];
  } {
    const history = this.getHistory();
    const existingAch = this.getAchievements();
    const selfPart =
      input.participants.find((p) => p.isSelf) ??
      input.participants.find((p) => !p.isBot) ??
      input.participants[0];

    const entry: MatchHistoryEntry = {
      id: `local_${Date.now()}_${Math.floor(Math.random() * 10000)}`,
      roomCode: input.roomCode,
      mode: input.mode,
      victoryMode: input.victoryMode,
      winnerName: input.winnerName,
      winnerColor: input.winnerColor,
      selfWon: Boolean(selfPart?.isWinner),
      selfEmpireColor: selfPart?.empireColor ?? 'blue',
      rounds: input.rounds,
      durationSec: input.durationSec,
      battles: selfPart?.battles ?? 0,
      conquests: selfPart?.conquests ?? 0,
      eliminations: selfPart?.eliminations ?? 0,
      cardsTraded: selfPart?.cardsTraded ?? 0,
      endedAt: new Date().toISOString(),
    };

    const alreadyUnlocked = new Set<AchievementId>(existingAch.map((a) => a.id));
    const newlyUnlocked = evaluateUnlockedAchievements(
      {
        mode: input.mode,
        victoryMode: input.victoryMode,
        rounds: input.rounds,
        won: entry.selfWon,
        empireColor: entry.selfEmpireColor,
        battles: entry.battles,
        conquests: entry.conquests,
        eliminations: entry.eliminations,
        cardsTraded: entry.cardsTraded,
      },
      history.map((h) => ({ won: h.selfWon, empireColor: h.selfEmpireColor })),
      alreadyUnlocked
    );

    const nextHistory = [entry, ...history].slice(0, MAX_LOCAL_HISTORY);
    this.storage.setItem(GUEST_HISTORY_KEY, JSON.stringify(nextHistory));

    if (newlyUnlocked.length > 0) {
      const nowIso = new Date().toISOString();
      const nextAch: UnlockedAchievement[] = [
        ...existingAch,
        ...newlyUnlocked.map((id) => ({ id, unlockedAt: nowIso })),
      ];
      this.storage.setItem(GUEST_ACHIEVEMENTS_KEY, JSON.stringify(nextAch));
    }

    return { entry, newlyUnlocked };
  }
}

