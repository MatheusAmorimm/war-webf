import type { AchievementId } from '@/application/account/achievements';
import type { ArmyColor, VictoryMode } from '@/domain/model/rules';
import type { AvatarPresetId } from '@/application/account/avatars';
import type { PasswordRecoveryToken } from '@/application/security/auth-recovery';

export interface AccountProfile {
  readonly id: string;
  readonly email: string | null;
  readonly username: string;
  readonly displayName: string;
  readonly friendCode: string;
  readonly favoriteEmpire: ArmyColor;
  readonly avatarPreset: AvatarPresetId;
  readonly avatarPhoto: string | null;
}

export interface MatchParticipantRecord {
  readonly seatName: string;
  readonly empireColor: ArmyColor;
  readonly isBot: boolean;
  readonly isWinner: boolean;
  readonly isSelf: boolean;
  readonly battles: number;
  readonly conquests: number;
  readonly eliminations: number;
  readonly cardsTraded: number;
  readonly armiesLostAttacking: number;
  readonly armiesInflicted: number;
}

export interface MatchRecordInput {
  readonly roomCode: string | null;
  readonly mode: 'online' | 'local';
  readonly victoryMode: VictoryMode;
  readonly winnerName: string;
  readonly winnerColor: ArmyColor;
  readonly rounds: number;
  readonly durationSec: number;
  readonly participants: readonly MatchParticipantRecord[];
}

export interface MatchHistoryEntry {
  readonly id: string;
  readonly roomCode: string | null;
  readonly mode: 'online' | 'local';
  readonly victoryMode: VictoryMode;
  readonly winnerName: string;
  readonly winnerColor: ArmyColor;
  readonly selfWon: boolean;
  readonly selfEmpireColor: ArmyColor;
  readonly rounds: number;
  readonly durationSec: number;
  readonly battles: number;
  readonly conquests: number;
  readonly eliminations: number;
  readonly cardsTraded: number;
  readonly armiesLostAttacking?: number;
  readonly armiesInflicted?: number;
  readonly endedAt: string;
}

export interface UnlockedAchievement {
  readonly id: AchievementId;
  readonly unlockedAt: string;
}

export interface FriendEntry {
  readonly friendshipId: string;
  readonly profileId: string;
  readonly username: string;
  readonly displayName: string;
  readonly friendCode: string;
  readonly favoriteEmpire: ArmyColor;
  readonly avatarPreset?: AvatarPresetId;
  readonly status: 'pending' | 'accepted' | 'declined';
  readonly direction: 'incoming' | 'outgoing';
}

export interface RoomInviteEntry {
  readonly id: string;
  readonly roomCode: string;
  readonly fromProfileId: string;
  readonly fromDisplayName: string;
  readonly fromUsername: string;
  readonly createdAt: string;
}

export type PresenceStatus = 'auth' | 'hub' | 'lobby' | 'playing';

export interface OpsDailyActivityPoint {
  readonly day: string;
  readonly matches: number;
  readonly signups: number;
}

export interface OpsEmpireDistributionEntry {
  readonly color: ArmyColor;
  readonly count: number;
}

export interface OpsRecentMatchEntry {
  readonly id: string;
  readonly mode: 'online' | 'local';
  readonly victoryMode: VictoryMode;
  readonly winnerColor: ArmyColor;
  readonly rounds: number;
  readonly durationSec: number;
  readonly playerCount: number;
  readonly botCount: number;
  readonly endedAt: string;
}

export interface OpsDashboardMetrics {
  readonly generatedAt: string;
  readonly live: {
    readonly playersOnline: number;
    readonly authenticatedOnline: number;
    readonly guestsOnline: number;
    readonly playingPlayers: number;
    readonly lobbyPlayers: number;
    readonly activeMatchesTotal: number;
    readonly activeMatchesOnline: number;
    readonly activeMatchesLocal: number;
    readonly waitingLobbies: number;
  };
  readonly users: {
    readonly totalRegistered: number;
    readonly confirmedEmails: number;
    readonly new24h: number;
    readonly new7d: number;
    readonly new30d: number;
    readonly active7d: number;
  };
  readonly matches: {
    readonly totalFinished: number;
    readonly finished24h: number;
    readonly finished7d: number;
    readonly onlineCount: number;
    readonly localCount: number;
    readonly objectiveWins: number;
    readonly dominationWins: number;
    readonly avgRounds: number;
    readonly avgDurationSec: number;
    readonly totalBattles: number;
    readonly totalConquests: number;
    readonly totalEliminations: number;
  };
  readonly social: {
    readonly acceptedFriendships: number;
    readonly pendingFriendships: number;
    readonly pendingInvites: number;
    readonly totalAchievementsUnlocked: number;
  };
  readonly security?: {
    readonly hits24h: number;
    readonly hits7d: number;
    readonly totalEvents: number;
    readonly recentEvents: readonly {
      readonly eventType: string;
      readonly detail: string;
      readonly createdAt: string;
    }[];
  };
  readonly dailyActivity: readonly OpsDailyActivityPoint[];
  readonly empireDistribution: readonly OpsEmpireDistributionEntry[];
  readonly recentMatches: readonly OpsRecentMatchEntry[];
}

export interface AccountState {
  readonly supabaseConfigured: boolean;
  readonly ready: boolean;
  readonly profile: AccountProfile | null;
  readonly passwordRecoveryPending: boolean;
  readonly isOperator: boolean;
  readonly history: readonly MatchHistoryEntry[];
  readonly achievements: readonly UnlockedAchievement[];
  readonly friends: readonly FriendEntry[];
  readonly invites: readonly RoomInviteEntry[];
  readonly guestAvatarPreset: AvatarPresetId;
  readonly guestAvatarPhoto: string | null;
}

export interface ActionResult<T = void> {
  readonly ok: boolean;
  readonly error?: string;
  readonly data?: T;
}

export interface AccountPort {
  getState(): AccountState;
  subscribe(listener: (state: AccountState) => void): () => void;
  init(): Promise<void>;
  signUp(params: {
    email: string;
    password: string;
    username: string;
    displayName: string;
  }): Promise<ActionResult>;
  signIn(params: { email: string; password: string }): Promise<ActionResult>;
  requestPasswordReset(params: { email: string }): Promise<ActionResult>;
  beginPasswordRecovery(token: PasswordRecoveryToken): Promise<ActionResult>;
  completePasswordRecovery(params: { newPassword: string }): Promise<ActionResult>;
  cancelPasswordRecovery(): Promise<void>;
  changePassword(params: {
    currentPassword: string;
    newPassword: string;
  }): Promise<ActionResult>;
  signOut(): Promise<void>;
  updateProfile(params: {
    displayName: string;
    favoriteEmpire: ArmyColor;
    avatarPreset?: AvatarPresetId;
    avatarPhoto?: string | null;
  }): Promise<ActionResult>;
  updateGuestAvatar(params: {
    avatarPreset: AvatarPresetId;
    avatarPhoto: string | null;
  }): void;
  exportMyData(): Promise<ActionResult<string>>;
  deleteAccount(): Promise<ActionResult>;
  recordMatch(input: MatchRecordInput): Promise<ActionResult<AchievementId[]>>;
  refreshHistory(): Promise<void>;
  refreshSocial(): Promise<void>;
  reportPresence(params: {
    status: PresenceStatus;
    roomKey?: string | null;
    matchMode?: 'online' | 'local' | null;
  }): void;
  clearPresence(): void;
  reportSecurityTrap(kind: 'ui_honeypot' | 'bot_submit_burst'): void;
  fetchOpsMetrics(): Promise<ActionResult<OpsDashboardMetrics>>;
  sendFriendRequest(usernameOrCode: string): Promise<ActionResult>;
  respondFriendRequest(friendshipId: string, accept: boolean): Promise<ActionResult>;
  removeFriend(friendshipId: string): Promise<ActionResult>;
  sendRoomInvite(friendProfileId: string, roomCode: string): Promise<ActionResult>;
  dismissRoomInvite(inviteId: string): Promise<ActionResult>;
}

