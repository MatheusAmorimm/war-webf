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
import {
  isAvatarPresetId,
  isValidAvatarDataUrl,
  type AvatarPresetId,
} from '@/application/account/avatars';

const GUEST_HISTORY_KEY = 'war:guest:history';
const GUEST_ACHIEVEMENTS_KEY = 'war:guest:achievements';
const GUEST_AVATAR_KEY = 'fg:guest:avatar';
const MAX_LOCAL_HISTORY = 50;

export interface GuestAvatarConfig {
  readonly avatarPreset: AvatarPresetId;
  readonly avatarPhoto: string | null;
}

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

  getAvatar(): GuestAvatarConfig {
    try {
      const raw = this.storage.getItem(GUEST_AVATAR_KEY);
      if (!raw) return { avatarPreset: 'marshal', avatarPhoto: null };
      const parsed = JSON.parse(raw) as { avatarPreset?: unknown; avatarPhoto?: unknown };
      const preset = isAvatarPresetId(parsed.avatarPreset) ? parsed.avatarPreset : 'marshal';
      const photo =
        typeof parsed.avatarPhoto === 'string' && isValidAvatarDataUrl(parsed.avatarPhoto)
          ? parsed.avatarPhoto
          : null;
      return { avatarPreset: preset, avatarPhoto: photo };
    } catch {
      return { avatarPreset: 'marshal', avatarPhoto: null };
    }
  }

  setAvatar(config: GuestAvatarConfig): void {
    const safePhoto =
      config.avatarPhoto && isValidAvatarDataUrl(config.avatarPhoto) ? config.avatarPhoto : null;
    this.storage.setItem(
      GUEST_AVATAR_KEY,
      JSON.stringify({ avatarPreset: config.avatarPreset, avatarPhoto: safePhoto })
    );
  }

  exportData(): string {
    return JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        mode: 'guest-local',
        avatar: {
          preset: this.getAvatar().avatarPreset,
          hasCustomPhoto: Boolean(this.getAvatar().avatarPhoto),
        },
        history: this.getHistory(),
        achievements: this.getAchievements(),
      },
      null,
      2
    );
  }

  clearAll(): void {
    this.storage.removeItem(GUEST_HISTORY_KEY);
    this.storage.removeItem(GUEST_ACHIEVEMENTS_KEY);
    this.storage.removeItem(GUEST_AVATAR_KEY);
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
      armiesLostAttacking: selfPart?.armiesLostAttacking ?? 0,
      armiesInflicted: selfPart?.armiesInflicted ?? 0,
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

