import type { AchievementId } from '@/application/account/achievements';
import type { ArmyColor, VictoryMode } from '@/domain/model/rules';
import type { AvatarPresetId } from '@/application/account/avatars';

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

export interface AccountState {
  readonly supabaseConfigured: boolean;
  readonly ready: boolean;
  readonly profile: AccountProfile | null;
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
  sendFriendRequest(usernameOrCode: string): Promise<ActionResult>;
  respondFriendRequest(friendshipId: string, accept: boolean): Promise<ActionResult>;
  removeFriend(friendshipId: string): Promise<ActionResult>;
  sendRoomInvite(friendProfileId: string, roomCode: string): Promise<ActionResult>;
  dismissRoomInvite(inviteId: string): Promise<ActionResult>;
}

