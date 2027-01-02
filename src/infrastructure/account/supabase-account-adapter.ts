import type { SupabaseClient, User } from '@supabase/supabase-js';
import {
  evaluateUnlockedAchievements,
  type AchievementId,
} from '@/application/account/achievements';
import { isBlockedName } from '@/application/security/content-moderation';
import type { PasswordRecoveryToken } from '@/application/security/auth-recovery';
import { validatePassword } from '@/application/security/password-policy';
import type {
  AccountPort,
  AccountProfile,
  AccountState,
  ActionResult,
  FriendEntry,
  MatchHistoryEntry,
  MatchRecordInput,
  OpsDashboardMetrics,
  PresenceStatus,
  RoomInviteEntry,
  UnlockedAchievement,
} from '@/application/ports/account-port';
import type { StoragePort } from '@/application/ports/storage-port';
import type { ArmyColor } from '@/domain/model/rules';
import { DEFAULT_REQUEST_TIMEOUT_MS, fetchWithTimeout, withTimeout } from '@/infrastructure/net/http-client';
import {
  isAvatarPresetId,
  isValidAvatarDataUrl,
  type AvatarPresetId,
} from '@/application/account/avatars';
import { LocalAccountStore } from './local-account-store';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SIMPLE_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TIMEOUT_MSG = 'Tempo limite excedido (10s). Verifique sua conexão e tente novamente.';

function isValidUuid(id: string): boolean {
  return UUID_REGEX.test(id);
}

function safeErrorText(err: unknown, fallback: string): string {
  if (err instanceof Error && err.name === 'RequestTimeoutError') {
    return err.message;
  }
  return fallback;
}

function sanitizeDisplayName(raw: string): string {
  // eslint-disable-next-line no-control-regex
  return raw.replace(/\s+/g, ' ').replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, 16);
}

function sanitizeUsername(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^@+/, '')
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, 16);
}

interface ProfileRow {
  id: string;
  username: string;
  display_name: string;
  friend_code: string;
  favorite_empire: ArmyColor;
  avatar_preset?: string;
  avatar_photo?: string | null;
}

interface MatchRow {
  id: string;
  room_code: string | null;
  mode: 'online' | 'local';
  victory_mode: 'objective' | 'domination';
  winner_name: string;
  winner_color: ArmyColor;
  winner_profile_id: string | null;
  rounds: number;
  duration_sec: number;
  ended_at: string;
  match_participants: Array<{
    profile_id: string | null;
    empire_color: ArmyColor;
    is_winner: boolean;
    battles: number;
    conquests: number;
    eliminations: number;
    cards_traded: number;
    armies_lost_attacking?: number;
    armies_inflicted?: number;
  }>;
}

interface MatchHistoryRpcRow {
  id: string;
  room_code: string | null;
  mode: 'online' | 'local';
  victory_mode: 'objective' | 'domination';
  winner_name: string;
  winner_color: ArmyColor;
  self_won: boolean;
  self_empire_color: ArmyColor;
  rounds: number;
  duration_sec: number;
  battles: number;
  conquests: number;
  eliminations: number;
  cards_traded: number;
  armies_lost_attacking: number;
  armies_inflicted: number;
  ended_at: string;
}

interface AchievementRow {
  achievement_id: AchievementId;
  unlocked_at: string;
}

interface FriendshipRow {
  id: string;
  requester_id: string;
  addressee_id: string;
  status: 'pending' | 'accepted' | 'declined';
  requester: ProfileRow | ProfileRow[] | null;
  addressee: ProfileRow | ProfileRow[] | null;
}

interface RoomInviteRow {
  id: string;
  room_code: string;
  from_profile_id: string;
  created_at: string;
  sender: ProfileRow | ProfileRow[] | null;
}

function unwrapSingle<T>(val: T | T[] | null | undefined): T | null {
  if (!val) return null;
  return Array.isArray(val) ? (val[0] ?? null) : val;
}

function translateAuthError(message: string): string {
  const lower = message.toLowerCase();
  if (lower.includes('invalid login credentials')) return 'E-mail ou senha incorretos.';
  if (lower.includes('already registered')) return 'Este e-mail já está cadastrado.';
  if (
    lower.includes('password should be at least') ||
    lower.includes('password should contain')
  ) {
    return 'A senha precisa ter 8+ caracteres, maiúscula, minúscula, número e símbolo.';
  }
  if (lower.includes('email not confirmed')) return 'Confirme seu e-mail antes de entrar.';
  if (lower.includes('email rate limit') || lower.includes('over_email_send_rate_limit')) {
    return 'Limite de envio de e-mails atingido. Aguarde alguns minutos e tente novamente.';
  }
  if (lower.includes('only request this after')) {
    return 'Aguarde 60 segundos antes de solicitar outro e-mail.';
  }
  if (lower.includes('error sending confirmation')) {
    return 'Erro ao enviar e-mail de confirmação. Verifique a configuração SMTP (Resend) no Supabase.';
  }
  if (lower.includes('new password should be different') || lower.includes('same_password')) {
    return 'A nova senha precisa ser diferente da senha atual.';
  }
  if (
    lower.includes('otp_expired') ||
    lower.includes('token has expired') ||
    lower.includes('invalid claim')
  ) {
    return 'Link de recuperação inválido ou expirado. Solicite um novo e-mail.';
  }
  if (lower.includes('error sending recovery')) {
    return 'Erro ao enviar e-mail de recuperação. Verifique a configuração SMTP no Supabase.';
  }
  if (lower.includes('auth session missing')) {
    return 'Sessão de recuperação expirada ou ausente. Solicite um novo link por e-mail.';
  }
  if (lower.includes('duplicate key') || lower.includes('unique')) return 'Este nome de usuário já está em uso.';
  return message;
}

function generatePresenceClientId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID().toLowerCase();
    }
  } catch {
    // Fall back to pseudo-UUID below when crypto.randomUUID is unavailable.
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function asNum(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

function parseOpsMetrics(raw: unknown): OpsDashboardMetrics {
  const root = asRecord(raw);
  const live = asRecord(root['live']);
  const users = asRecord(root['users']);
  const matches = asRecord(root['matches']);
  const social = asRecord(root['social']);
  const security = asRecord(root['security']);
  const securityEventsRaw = Array.isArray(security['recent_events'])
    ? security['recent_events']
    : [];
  const dailyRaw = Array.isArray(root['daily_activity']) ? root['daily_activity'] : [];
  const empireRaw = Array.isArray(root['empire_distribution']) ? root['empire_distribution'] : [];
  const recentRaw = Array.isArray(root['recent_matches']) ? root['recent_matches'] : [];

  return {
    generatedAt:
      typeof root['generated_at'] === 'string'
        ? root['generated_at']
        : new Date().toISOString(),
    live: {
      playersOnline: asNum(live['players_online']),
      authenticatedOnline: asNum(live['authenticated_online']),
      guestsOnline: asNum(live['guests_online']),
      playingPlayers: asNum(live['playing_players']),
      lobbyPlayers: asNum(live['lobby_players']),
      activeMatchesTotal: asNum(live['active_matches_total']),
      activeMatchesOnline: asNum(live['active_matches_online']),
      activeMatchesLocal: asNum(live['active_matches_local']),
      waitingLobbies: asNum(live['waiting_lobbies']),
    },
    users: {
      totalRegistered: asNum(users['total_registered']),
      confirmedEmails: asNum(users['confirmed_emails']),
      new24h: asNum(users['new_24h']),
      new7d: asNum(users['new_7d']),
      new30d: asNum(users['new_30d']),
      active7d: asNum(users['active_7d']),
    },
    matches: {
      totalFinished: asNum(matches['total_finished']),
      finished24h: asNum(matches['finished_24h']),
      finished7d: asNum(matches['finished_7d']),
      onlineCount: asNum(matches['online_count']),
      localCount: asNum(matches['local_count']),
      objectiveWins: asNum(matches['objective_wins']),
      dominationWins: asNum(matches['domination_wins']),
      avgRounds: asNum(matches['avg_rounds']),
      avgDurationSec: asNum(matches['avg_duration_sec']),
      totalBattles: asNum(matches['total_battles']),
      totalConquests: asNum(matches['total_conquests']),
      totalEliminations: asNum(matches['total_eliminations']),
    },
    social: {
      acceptedFriendships: asNum(social['accepted_friendships']),
      pendingFriendships: asNum(social['pending_friendships']),
      pendingInvites: asNum(social['pending_invites']),
      totalAchievementsUnlocked: asNum(social['total_achievements_unlocked']),
    },
    ...(root['security']
      ? {
          security: {
            hits24h: asNum(security['hits_24h']),
            hits7d: asNum(security['hits_7d']),
            totalEvents: asNum(security['total_events']),
            recentEvents: securityEventsRaw.map((entry) => {
              const e = asRecord(entry);
              return {
                eventType: typeof e['event_type'] === 'string' ? e['event_type'] : 'unknown',
                detail: typeof e['detail'] === 'string' ? e['detail'] : '',
                createdAt: typeof e['created_at'] === 'string' ? e['created_at'] : '',
              };
            }),
          },
        }
      : {}),
    dailyActivity: dailyRaw.map((entry) => {
      const e = asRecord(entry);
      return {
        day: typeof e['day'] === 'string' ? e['day'] : '',
        matches: asNum(e['matches']),
        signups: asNum(e['signups']),
      };
    }),
    empireDistribution: empireRaw.map((entry) => {
      const e = asRecord(entry);
      return {
        color: (typeof e['color'] === 'string' ? e['color'] : 'blue') as ArmyColor,
        count: asNum(e['count']),
      };
    }),
    recentMatches: recentRaw.map((entry) => {
      const e = asRecord(entry);
      return {
        id: typeof e['id'] === 'string' ? e['id'] : '',
        mode: e['mode'] === 'online' ? 'online' : 'local',
        victoryMode: e['victory_mode'] === 'domination' ? 'domination' : 'objective',
        winnerColor: (typeof e['winner_color'] === 'string' ? e['winner_color'] : 'blue') as ArmyColor,
        rounds: asNum(e['rounds']),
        durationSec: asNum(e['duration_sec']),
        playerCount: asNum(e['player_count']),
        botCount: asNum(e['bot_count']),
        endedAt: typeof e['ended_at'] === 'string' ? e['ended_at'] : '',
      };
    }),
  };
}

function purgeLegacySupabaseAuthStorage(): void {
  if (typeof window === 'undefined') return;
  for (const store of [window.localStorage, window.sessionStorage]) {
    try {
      const keysToRemove: string[] = [];
      for (let i = 0; i < store.length; i += 1) {
        const key = store.key(i);
        if (key && /^sb-.*-auth-token/i.test(key)) {
          keysToRemove.push(key);
        }
      }
      for (const key of keysToRemove) {
        store.removeItem(key);
      }
    } catch {
      // Ignore storage errors in restricted browsing modes.
    }
  }
}

export class SupabaseAccountAdapter implements AccountPort {
  private readonly url: string;
  private readonly anonKey: string;
  private readonly configured: boolean;
  private readonly localStore: LocalAccountStore;
  private readonly listeners = new Set<(state: AccountState) => void>();
  private readonly presenceClientId = generatePresenceClientId();

  private client: SupabaseClient | null = null;
  private clientPromise: Promise<SupabaseClient | null> | null = null;
  private authUser: User | null = null;
  private recoveryMode = false;
  private recoverySession: { accessToken: string; refreshToken: string } | null = null;
  private socialPollTimer: number | null = null;
  private presenceTimer: number | null = null;
  private lastPresenceKey = '';
  private currentPresence: {
    status: PresenceStatus;
    roomKey: string | null;
    matchMode: 'online' | 'local' | null;
  } | null = null;
  private state: AccountState;

  constructor(storage: StoragePort) {
    this.localStore = new LocalAccountStore(storage);
    // Injected at build time via explicit allowlist in vite.config.ts (never exposes service_role).
    const rawUrl = typeof __SUPABASE_URL__ === 'string' ? __SUPABASE_URL__ : '';
    const rawKey =
      typeof __SUPABASE_PUBLISHABLE_KEY__ === 'string' ? __SUPABASE_PUBLISHABLE_KEY__ : '';
    this.url = rawUrl.trim();
    this.anonKey = rawKey.trim();
    this.configured = Boolean(this.url && this.anonKey);

    const guestAvatar = this.localStore.getAvatar();
    this.state = {
      supabaseConfigured: this.configured,
      ready: false,
      profile: null,
      passwordRecoveryPending: false,
      isOperator: false,
      history: this.localStore.getHistory(),
      achievements: this.localStore.getAchievements(),
      friends: [],
      invites: [],
      guestAvatarPreset: guestAvatar.avatarPreset,
      guestAvatarPhoto: guestAvatar.avatarPhoto,
    };
  }

  getState(): AccountState {
    return this.state;
  }

  subscribe(listener: (state: AccountState) => void): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => this.listeners.delete(listener);
  }

  private emit(patch: Partial<AccountState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }

  private async ensureClient(): Promise<SupabaseClient | null> {
    if (!this.configured) return null;
    if (this.client) return this.client;
    if (this.clientPromise) return this.clientPromise;

    this.clientPromise = import('@supabase/supabase-js')
      .then(({ createClient }) => {
        if (!this.client) {
          this.client = createClient(this.url, this.anonKey, {
            auth: {
              // Security: keep JWT sessions strictly in memory so reopening/reloading never auto-logs in.
              persistSession: false,
              autoRefreshToken: true,
              detectSessionInUrl: false,
            },
          });
        }
        return this.client;
      })
      .catch((err) => {
        this.clientPromise = null;
        throw err;
      });
    return this.clientPromise;
  }

  async init(): Promise<void> {
    // Purge any previously persisted Supabase JWT tokens from older versions.
    purgeLegacySupabaseAuthStorage();
    this.authUser = null;

    if (!this.configured) {
      this.emit({ ready: true });
      return;
    }
    const client = await this.ensureClient();
    if (!client) {
      this.emit({ ready: true });
      return;
    }

    this.emit({
      ready: true,
      profile: null,
      isOperator: false,
    });

    client.auth.onAuthStateChange((_event, session) => {
      if (this.recoveryMode || _event === 'PASSWORD_RECOVERY') {
        if (session?.user) {
          this.authUser = session.user;
        }
        return;
      }
      const nextUser = session?.user ?? null;
      const changed = nextUser?.id !== this.authUser?.id;
      this.authUser = nextUser;
      if (!nextUser) {
        this.stopSocialPolling();
        this.emit({
          profile: null,
          isOperator: false,
          history: this.localStore.getHistory(),
          achievements: this.localStore.getAchievements(),
          friends: [],
          invites: [],
        });
      } else if (changed) {
        void this.loadAccountData(client, nextUser);
        this.startSocialPolling(client);
      }
    });
  }

  private startSocialPolling(client: SupabaseClient): void {
    this.stopSocialPolling();
    if (typeof window === 'undefined') return;
    this.socialPollTimer = window.setInterval(() => {
      if (
        !this.authUser ||
        (typeof document !== 'undefined' && document.visibilityState !== 'visible')
      ) {
        return;
      }
      void this.fetchSocialData(client, this.authUser.id);
    }, 20_000);
  }

  private stopSocialPolling(): void {
    if (this.socialPollTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.socialPollTimer);
      this.socialPollTimer = null;
    }
  }

  private async loadAccountData(client: SupabaseClient, user: User): Promise<ActionResult> {
    // Prefer encrypted RPC from migration 002; gracefully fall back to migration 001 table query.
    let row: ProfileRow | null = null;
    const rpcRes = await client.rpc('get_my_decrypted_profile');
    if (!rpcRes.error && Array.isArray(rpcRes.data) && rpcRes.data.length > 0) {
      row = rpcRes.data[0] as ProfileRow;
    } else {
      const profileRes = await client
        .from('profiles')
        .select('id, username, display_name, friend_code, favorite_empire')
        .eq('id', user.id)
        .maybeSingle();

      if (profileRes.error) {
        this.emit({ profile: null });
        return {
          ok: false,
          error: `Erro ao carregar perfil no Supabase (${profileRes.error.message}). Confira se as migrations foram aplicadas neste projeto.`,
        };
      }
      row = profileRes.data as ProfileRow | null;
    }

    const avatarPreset: AvatarPresetId = isAvatarPresetId(row?.avatar_preset)
      ? row.avatar_preset
      : 'marshal';
    const avatarPhoto =
      row?.avatar_photo && isValidAvatarDataUrl(row.avatar_photo) ? row.avatar_photo : null;

    const profile: AccountProfile | null = row
      ? {
          id: row.id,
          email: user.email ?? null,
          username: row.username,
          displayName: row.display_name,
          friendCode: row.friend_code,
          favoriteEmpire: row.favorite_empire,
          avatarPreset,
          avatarPhoto,
        }
      : null;

    this.emit({ profile });
    await Promise.all([
      this.fetchHistoryAndAchievements(client, user.id),
      this.fetchSocialData(client, user.id),
      this.checkOperatorRole(client),
    ]);
    return { ok: true };
  }

  private async checkOperatorRole(client: SupabaseClient): Promise<void> {
    try {
      const rpcRes = await withTimeout(
        client.rpc('is_ops_operator'),
        DEFAULT_REQUEST_TIMEOUT_MS,
        TIMEOUT_MSG
      );
      if (rpcRes.error) {
        this.emit({ isOperator: false });
        return;
      }
      this.emit({ isOperator: Boolean(rpcRes.data) });
    } catch {
      this.emit({ isOperator: false });
    }
  }

  private async fetchHistoryAndAchievements(
    client: SupabaseClient,
    userId: string
  ): Promise<void> {
    const fetchHistory = async (): Promise<MatchHistoryEntry[] | null> => {
      // Prefer decrypted SECURITY DEFINER RPC from migration 003 (avoids recursive RLS).
      try {
        const rpcRes = await withTimeout(
          client.rpc('get_my_match_history', { p_limit: 50 }),
          DEFAULT_REQUEST_TIMEOUT_MS,
          TIMEOUT_MSG
        );
        if (!rpcRes.error && Array.isArray(rpcRes.data)) {
          return (rpcRes.data as MatchHistoryRpcRow[]).map((m) => ({
            id: m.id,
            roomCode: m.room_code,
            mode: m.mode,
            victoryMode: m.victory_mode,
            winnerName: m.winner_name,
            winnerColor: m.winner_color,
            selfWon: Boolean(m.self_won),
            selfEmpireColor: m.self_empire_color ?? m.winner_color,
            rounds: m.rounds,
            durationSec: m.duration_sec,
            battles: m.battles ?? 0,
            conquests: m.conquests ?? 0,
            eliminations: m.eliminations ?? 0,
            cardsTraded: m.cards_traded ?? 0,
            armiesLostAttacking: m.armies_lost_attacking ?? 0,
            armiesInflicted: m.armies_inflicted ?? 0,
            endedAt: m.ended_at,
          }));
        }
        if (rpcRes.error) {
          console.warn('RPC get_my_match_history indisponível, tentando fallback RLS:', rpcRes.error.message);
        }
      } catch (err) {
        console.warn('Falha ao chamar get_my_match_history:', err);
      }

      try {
        const matchesRes = await withTimeout(
          client
            .from('matches')
            .select(
              'id, room_code, mode, victory_mode, winner_name, winner_color, winner_profile_id, rounds, duration_sec, ended_at, match_participants(profile_id, empire_color, is_winner, battles, conquests, eliminations, cards_traded, armies_lost_attacking, armies_inflicted)'
            )
            .order('ended_at', { ascending: false })
            .limit(50),
          DEFAULT_REQUEST_TIMEOUT_MS,
          TIMEOUT_MSG
        );
        if (matchesRes.error) {
          console.warn(
            'Erro ao carregar histórico de partidas no Supabase:',
            matchesRes.error.message
          );
          return null;
        }
        return ((matchesRes.data ?? []) as MatchRow[]).map((m) => {
          const participants = Array.isArray(m.match_participants) ? m.match_participants : [];
          const self = participants.find((p) => p.profile_id === userId);
          return {
            id: m.id,
            roomCode: m.room_code,
            mode: m.mode,
            victoryMode: m.victory_mode,
            winnerName: m.winner_name,
            winnerColor: m.winner_color,
            selfWon: Boolean(self?.is_winner || m.winner_profile_id === userId),
            selfEmpireColor: self?.empire_color ?? m.winner_color,
            rounds: m.rounds,
            durationSec: m.duration_sec,
            battles: self?.battles ?? 0,
            conquests: self?.conquests ?? 0,
            eliminations: self?.eliminations ?? 0,
            cardsTraded: self?.cards_traded ?? 0,
            armiesLostAttacking: self?.armies_lost_attacking ?? 0,
            armiesInflicted: self?.armies_inflicted ?? 0,
            endedAt: m.ended_at,
          };
        });
      } catch (err) {
        console.warn('Falha ao buscar histórico de partidas:', err);
        return null;
      }
    };

    const fetchAchievements = async (): Promise<UnlockedAchievement[] | null> => {
      try {
        const achRes = await withTimeout(
          client
            .from('player_achievements')
            .select('achievement_id, unlocked_at')
            .eq('profile_id', userId)
            .order('unlocked_at', { ascending: false }),
          DEFAULT_REQUEST_TIMEOUT_MS,
          TIMEOUT_MSG
        );
        if (achRes.error) {
          console.warn('Erro ao carregar conquistas no Supabase:', achRes.error.message);
          return null;
        }
        return ((achRes.data ?? []) as AchievementRow[]).map((a) => ({
          id: a.achievement_id,
          unlockedAt: a.unlocked_at,
        }));
      } catch (err) {
        console.warn('Falha ao buscar conquistas:', err);
        return null;
      }
    };

    const [history, achievements] = await Promise.all([fetchHistory(), fetchAchievements()]);

    // Preserve existing state when a query errors instead of silently wiping history to [].
    if (history !== null || achievements !== null) {
      this.emit({
        ...(history !== null ? { history } : {}),
        ...(achievements !== null ? { achievements } : {}),
      });
    }
  }

  private async fetchSocialData(client: SupabaseClient, userId: string): Promise<void> {
    if (!isValidUuid(userId)) return;
    const [friendsRes, invitesRes] = await Promise.all([
      withTimeout(
        client
          .from('friendships')
          .select(
            'id, requester_id, addressee_id, status, requester:profiles!friendships_requester_id_fkey(id, username, display_name, friend_code, favorite_empire), addressee:profiles!friendships_addressee_id_fkey(id, username, display_name, friend_code, favorite_empire)'
          )
          .or(`requester_id.eq.${userId},addressee_id.eq.${userId}`),
        DEFAULT_REQUEST_TIMEOUT_MS,
        TIMEOUT_MSG
      ),
      withTimeout(
        client
          .from('room_invites')
          .select(
            'id, room_code, from_profile_id, created_at, sender:profiles!room_invites_from_profile_id_fkey(id, username, display_name, friend_code, favorite_empire)'
          )
          .eq('to_profile_id', userId)
          .order('created_at', { ascending: false })
          .limit(20),
        DEFAULT_REQUEST_TIMEOUT_MS,
        TIMEOUT_MSG
      ),
    ]);

    const friends: FriendEntry[] = [];
    for (const row of (friendsRes.data ?? []) as FriendshipRow[]) {
      if (row.status === 'declined') continue;
      const incoming = row.addressee_id === userId;
      const other = unwrapSingle(incoming ? row.requester : row.addressee);
      if (!other) continue;
      friends.push({
        friendshipId: row.id,
        profileId: other.id,
        username: other.username,
        displayName: other.display_name,
        friendCode: other.friend_code,
        favoriteEmpire: other.favorite_empire,
        avatarPreset: isAvatarPresetId(other.avatar_preset) ? other.avatar_preset : 'marshal',
        status: row.status,
        direction: incoming ? 'incoming' : 'outgoing',
      });
    }

    const invites: RoomInviteEntry[] = [];
    for (const row of (invitesRes.data ?? []) as RoomInviteRow[]) {
      const sender = unwrapSingle(row.sender);
      invites.push({
        id: row.id,
        roomCode: row.room_code,
        fromProfileId: row.from_profile_id,
        fromDisplayName: sender?.display_name ?? 'Amigo',
        fromUsername: sender?.username ?? '',
        createdAt: row.created_at,
      });
    }

    this.emit({ friends, invites });
  }

  async signUp(params: {
    email: string;
    password: string;
    username: string;
    displayName: string;
  }): Promise<ActionResult> {
    const client = await this.ensureClient();
    if (!client) return { ok: false, error: 'Supabase não configurado.' };

    const username = sanitizeUsername(params.username);
    const displayName = sanitizeDisplayName(params.displayName);
    if (username.length < 3) {
      return { ok: false, error: 'Usuário precisa ter 3–16 caracteres (a-z, 0-9, _).' };
    }
    if (!displayName) {
      return { ok: false, error: 'Informe seu nome de comandante.' };
    }
    if (isBlockedName(username) || isBlockedName(displayName)) {
      return {
        ok: false,
        error: 'Este nome ou usuário não é permitido pelas regras de comunidade.',
      };
    }
    const pwdCheck = validatePassword(params.password);
    if (!pwdCheck.valid) {
      return {
        ok: false,
        error: 'A senha precisa ter 8+ caracteres, maiúscula, minúscula, número e símbolo.',
      };
    }

    try {
      const { data, error } = await withTimeout(
        client.auth.signUp({
          email: params.email.trim(),
          password: params.password,
          options: {
            ...(typeof window !== 'undefined' ? { emailRedirectTo: window.location.origin } : {}),
            data: {
              username,
              display_name: displayName,
            },
          },
        }),
        DEFAULT_REQUEST_TIMEOUT_MS,
        TIMEOUT_MSG
      );
      if (error) {
        return { ok: false, error: translateAuthError(error.message) };
      }
      // Supabase GoTrue returns HTTP 200 with empty identities and sends NO email if the email already exists in auth.users.
      if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
        return {
          ok: false,
          error:
            'Este e-mail já está registrado no Supabase Auth. Faça login ou exclua o usuário antigo em Authentication → Users.',
        };
      }
      if (data.user && data.session) {
        this.authUser = data.user;
        await this.loadAccountData(client, data.user);
        this.startSocialPolling(client);
      }
      return { ok: true };
    } catch (err) {
      return { ok: false, error: safeErrorText(err, 'Não foi possível criar a conta.') };
    }
  }

  async signIn(params: { email: string; password: string }): Promise<ActionResult> {
    const client = await this.ensureClient();
    if (!client) return { ok: false, error: 'Supabase não configurado.' };

    try {
      const { data, error } = await withTimeout(
        client.auth.signInWithPassword({
          email: params.email.trim(),
          password: params.password,
        }),
        DEFAULT_REQUEST_TIMEOUT_MS,
        TIMEOUT_MSG
      );
      if (error) {
        return { ok: false, error: translateAuthError(error.message) };
      }
      if (data.user) {
        this.authUser = data.user;
        const loaded = await this.loadAccountData(client, data.user);
        if (!loaded.ok) {
          return loaded;
        }
        this.startSocialPolling(client);
      }
      return { ok: true };
    } catch (err) {
      return { ok: false, error: safeErrorText(err, 'Não foi possível entrar. Tente novamente.') };
    }
  }

  async requestPasswordReset(params: { email: string }): Promise<ActionResult> {
    const cleanEmail = params.email.trim();
    if (!SIMPLE_EMAIL_REGEX.test(cleanEmail)) {
      return { ok: false, error: 'Informe um e-mail válido.' };
    }
    const client = await this.ensureClient();
    if (!client) return { ok: false, error: 'Supabase não configurado.' };

    try {
      const { error } = await withTimeout(
        typeof window !== 'undefined'
          ? client.auth.resetPasswordForEmail(cleanEmail, {
              redirectTo: window.location.origin,
            })
          : client.auth.resetPasswordForEmail(cleanEmail),
        DEFAULT_REQUEST_TIMEOUT_MS,
        TIMEOUT_MSG
      );
      if (error) {
        return { ok: false, error: translateAuthError(error.message) };
      }
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: safeErrorText(err, 'Não foi possível enviar o e-mail de recuperação.'),
      };
    }
  }

  async beginPasswordRecovery(token: PasswordRecoveryToken): Promise<ActionResult> {
    const client = await this.ensureClient();
    if (!client) return { ok: false, error: 'Supabase não configurado.' };

    // Must be set before SDK calls so onAuthStateChange never logs the user into the Hub.
    this.recoveryMode = true;
    try {
      const res =
        token.kind === 'session_tokens'
          ? await withTimeout(
              client.auth.setSession({
                access_token: token.accessToken,
                refresh_token: token.refreshToken,
              }),
              DEFAULT_REQUEST_TIMEOUT_MS,
              TIMEOUT_MSG
            )
          : await withTimeout(
              client.auth.verifyOtp({
                token_hash: token.tokenHash,
                type: 'recovery',
              }),
              DEFAULT_REQUEST_TIMEOUT_MS,
              TIMEOUT_MSG
            );

      if (res.error || !res.data.user) {
        this.recoveryMode = false;
        this.recoverySession = null;
        this.authUser = null;
        this.emit({ passwordRecoveryPending: false });
        return {
          ok: false,
          error: 'Link de recuperação inválido ou expirado. Solicite um novo e-mail.',
        };
      }

      this.recoverySession = res.data.session
        ? {
            accessToken: res.data.session.access_token,
            refreshToken: res.data.session.refresh_token,
          }
        : token.kind === 'session_tokens'
          ? {
              accessToken: token.accessToken,
              refreshToken: token.refreshToken,
            }
          : null;

      const sessCheck = await client.auth.getSession();
      if (!sessCheck.data.session && this.recoverySession) {
        await withTimeout(
          client.auth.setSession({
            access_token: this.recoverySession.accessToken,
            refresh_token: this.recoverySession.refreshToken,
          }),
          DEFAULT_REQUEST_TIMEOUT_MS,
          TIMEOUT_MSG
        );
      }

      this.authUser = res.data.user;
      this.emit({ passwordRecoveryPending: true, profile: null });
      return { ok: true };
    } catch (err) {
      this.recoveryMode = false;
      this.recoverySession = null;
      this.authUser = null;
      this.emit({ passwordRecoveryPending: false });
      return {
        ok: false,
        error: safeErrorText(
          err,
          'Link de recuperação inválido ou expirado. Solicite um novo e-mail.'
        ),
      };
    }
  }

  async completePasswordRecovery(params: { newPassword: string }): Promise<ActionResult> {
    if (!validatePassword(params.newPassword).valid) {
      return {
        ok: false,
        error: 'A senha precisa ter 8+ caracteres, maiúscula, minúscula, número e símbolo.',
      };
    }
    const client = await this.ensureClient();
    if (!client || !this.recoveryMode || !this.authUser) {
      return {
        ok: false,
        error: 'Sessão de recuperação expirada. Solicite um novo link.',
      };
    }

    try {
      const sessCheck = await client.auth.getSession();
      if (!sessCheck.data.session && this.recoverySession) {
        const rehydrate = await withTimeout(
          client.auth.setSession({
            access_token: this.recoverySession.accessToken,
            refresh_token: this.recoverySession.refreshToken,
          }),
          DEFAULT_REQUEST_TIMEOUT_MS,
          TIMEOUT_MSG
        );
        if (rehydrate.error) {
          return { ok: false, error: translateAuthError(rehydrate.error.message) };
        }
      }

      const { error } = await withTimeout(
        client.auth.updateUser({ password: params.newPassword }),
        DEFAULT_REQUEST_TIMEOUT_MS,
        TIMEOUT_MSG
      );
      if (error) {
        return { ok: false, error: translateAuthError(error.message) };
      }

      try {
        await client.auth.signOut();
      } catch {
        // Ignore signOut cleanup errors after successful password change.
      }
      this.recoveryMode = false;
      this.recoverySession = null;
      this.authUser = null;
      this.emit({ passwordRecoveryPending: false, profile: null });
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: safeErrorText(err, 'Não foi possível redefinir a senha. Tente novamente.'),
      };
    }
  }

  async cancelPasswordRecovery(): Promise<void> {
    this.recoveryMode = false;
    this.recoverySession = null;
    this.authUser = null;
    if (this.client) {
      try {
        await this.client.auth.signOut();
      } catch {
        // Ignore signOut cleanup errors when cancelling recovery.
      }
    }
    this.emit({ passwordRecoveryPending: false, profile: null });
  }

  async changePassword(params: {
    currentPassword: string;
    newPassword: string;
  }): Promise<ActionResult> {
    const client = await this.ensureClient();
    const user = this.authUser;
    if (!client || !user) {
      return { ok: false, error: 'Faça login para alterar sua senha.' };
    }
    if (!user.email) {
      return {
        ok: false,
        error: 'Sua conta não possui e-mail associado para troca de senha.',
      };
    }
    if (params.currentPassword.length === 0) {
      return { ok: false, error: 'Informe sua senha atual.' };
    }
    if (!validatePassword(params.newPassword).valid) {
      return {
        ok: false,
        error: 'A nova senha precisa ter 8+ caracteres, maiúscula, minúscula, número e símbolo.',
      };
    }
    if (params.newPassword === params.currentPassword) {
      return { ok: false, error: 'A nova senha precisa ser diferente da senha atual.' };
    }

    try {
      const verifyRes = await withTimeout(
        client.auth.signInWithPassword({
          email: user.email,
          password: params.currentPassword,
        }),
        DEFAULT_REQUEST_TIMEOUT_MS,
        TIMEOUT_MSG
      );
      if (verifyRes.error) {
        const lower = verifyRes.error.message.toLowerCase();
        return {
          ok: false,
          error: lower.includes('invalid login credentials')
            ? 'Senha atual incorreta.'
            : translateAuthError(verifyRes.error.message),
        };
      }

      const updateRes = await withTimeout(
        client.auth.updateUser({ password: params.newPassword }),
        DEFAULT_REQUEST_TIMEOUT_MS,
        TIMEOUT_MSG
      );
      if (updateRes.error) {
        return { ok: false, error: translateAuthError(updateRes.error.message) };
      }
      return { ok: true };
    } catch (err) {
      return { ok: false, error: safeErrorText(err, 'Não foi possível alterar a senha.') };
    }
  }

  async signOut(): Promise<void> {
    this.stopSocialPolling();
    this.recoveryMode = false;
    this.recoverySession = null;
    if (this.client) {
      await this.client.auth.signOut();
    }
    this.authUser = null;
    this.emit({
      profile: null,
      isOperator: false,
      history: this.localStore.getHistory(),
      achievements: this.localStore.getAchievements(),
      friends: [],
      invites: [],
    });
  }

  async updateProfile(params: {
    displayName: string;
    favoriteEmpire: ArmyColor;
    avatarPreset?: AvatarPresetId;
    avatarPhoto?: string | null;
  }): Promise<ActionResult> {
    const client = await this.ensureClient();
    const user = this.authUser;
    if (!client || !user) return { ok: false, error: 'Faça login para editar seu perfil.' };

    const displayName = sanitizeDisplayName(params.displayName);
    if (!displayName) return { ok: false, error: 'Nome de comandante inválido.' };
    if (isBlockedName(displayName)) {
      return { ok: false, error: 'Este nome não é permitido pelas regras de comunidade.' };
    }

    const nextPreset: AvatarPresetId =
      params.avatarPreset ?? this.state.profile?.avatarPreset ?? 'marshal';
    const nextPhoto =
      params.avatarPhoto === undefined
        ? (this.state.profile?.avatarPhoto ?? null)
        : params.avatarPhoto;

    if (nextPhoto !== null && !isValidAvatarDataUrl(nextPhoto)) {
      return { ok: false, error: 'Foto de perfil inválida ou muito grande.' };
    }

    try {
      // Try encrypted RPC from migration 002 first; fall back to direct update on 001 schema.
      const rpcRes = await withTimeout(
        client.rpc('update_my_profile_secure', {
          p_display_name: displayName,
          p_favorite_empire: params.favoriteEmpire,
          p_avatar_preset: nextPreset,
          p_avatar_photo: nextPhoto,
        }),
        DEFAULT_REQUEST_TIMEOUT_MS,
        TIMEOUT_MSG
      );

      if (rpcRes.error) {
        const { error } = await withTimeout(
          client
            .from('profiles')
            .update({
              display_name: displayName,
              favorite_empire: params.favoriteEmpire,
              updated_at: new Date().toISOString(),
            })
            .eq('id', user.id),
          DEFAULT_REQUEST_TIMEOUT_MS,
          TIMEOUT_MSG
        );
        if (error) return { ok: false, error: translateAuthError(error.message) };
      }

      if (this.state.profile) {
        this.emit({
          profile: {
            ...this.state.profile,
            displayName,
            favoriteEmpire: params.favoriteEmpire,
            avatarPreset: nextPreset,
            avatarPhoto: nextPhoto,
          },
        });
      }
      return { ok: true };
    } catch (err) {
      return { ok: false, error: safeErrorText(err, 'Erro ao atualizar perfil.') };
    }
  }

  updateGuestAvatar(params: {
    avatarPreset: AvatarPresetId;
    avatarPhoto: string | null;
  }): void {
    const safePhoto =
      params.avatarPhoto && isValidAvatarDataUrl(params.avatarPhoto) ? params.avatarPhoto : null;
    this.localStore.setAvatar({ avatarPreset: params.avatarPreset, avatarPhoto: safePhoto });
    this.emit({ guestAvatarPreset: params.avatarPreset, guestAvatarPhoto: safePhoto });
  }

  async exportMyData(): Promise<ActionResult<string>> {
    const client = await this.ensureClient();
    const user = this.authUser;
    if (!client || !user) {
      return { ok: true, data: this.localStore.exportData() };
    }
    try {
      const rpcRes = await withTimeout(
        client.rpc('export_my_lgpd_data'),
        DEFAULT_REQUEST_TIMEOUT_MS,
        TIMEOUT_MSG
      );
      if (!rpcRes.error && rpcRes.data) {
        return { ok: true, data: JSON.stringify(rpcRes.data, null, 2) };
      }
      return {
        ok: true,
        data: JSON.stringify(
          {
            exportedAt: new Date().toISOString(),
            profile: this.state.profile,
            history: this.state.history,
            achievements: this.state.achievements,
            friendsCount: this.state.friends.length,
          },
          null,
          2
        ),
      };
    } catch (err) {
      return { ok: false, error: safeErrorText(err, 'Erro ao exportar dados.') };
    }
  }

  async deleteAccount(): Promise<ActionResult> {
    const client = await this.ensureClient();
    const user = this.authUser;
    if (!client || !user) {
      this.localStore.clearAll();
      this.emit({
        history: [],
        achievements: [],
        guestAvatarPreset: 'marshal',
        guestAvatarPhoto: null,
      });
      return { ok: true };
    }

    try {
      const { data: sessionData } = await client.auth.getSession();
      const token = sessionData.session?.access_token;
      let deleted = false;

      if (token) {
        try {
          const res = await fetchWithTimeout(
            '/api/account-delete',
            {
              method: 'POST',
              headers: { Authorization: `Bearer ${token}` },
            },
            8_000
          );
          if (res.ok) deleted = true;
        } catch {
          // Fall through to RPC deletion below.
        }
      }

      if (!deleted) {
        const rpcRes = await withTimeout(
          client.rpc('delete_my_account_data'),
          DEFAULT_REQUEST_TIMEOUT_MS,
          TIMEOUT_MSG
        );
        if (rpcRes.error) {
          return { ok: false, error: 'Não foi possível excluir sua conta agora.' };
        }
      }

      this.localStore.clearAll();
      await this.signOut();
      return { ok: true };
    } catch (err) {
      return { ok: false, error: safeErrorText(err, 'Erro ao excluir conta.') };
    }
  }

  async recordMatch(input: MatchRecordInput): Promise<ActionResult<AchievementId[]>> {
    const safeRoomCode = input.roomCode
      ? input.roomCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12) || null
      : null;
    const safeWinnerName = sanitizeDisplayName(input.winnerName) || 'Comandante';
    const safeInput: MatchRecordInput = {
      ...input,
      roomCode: safeRoomCode && safeRoomCode.length >= 4 ? safeRoomCode : null,
      winnerName: safeWinnerName,
      rounds: Math.max(1, Math.min(5000, Math.round(input.rounds))),
      durationSec: Math.max(0, Math.min(86400, Math.round(input.durationSec))),
      participants: input.participants.map((p) => ({
        ...p,
        seatName: sanitizeDisplayName(p.seatName) || 'Jogador',
        battles: Math.max(0, Math.round(p.battles)),
        conquests: Math.max(0, Math.round(p.conquests)),
        eliminations: Math.max(0, Math.round(p.eliminations)),
        cardsTraded: Math.max(0, Math.round(p.cardsTraded)),
        armiesLostAttacking: Math.max(0, Math.round(p.armiesLostAttacking)),
        armiesInflicted: Math.max(0, Math.round(p.armiesInflicted)),
      })),
    };

    const client = await this.ensureClient();
    const user = this.authUser;

    // Guest or unconfigured mode: persist locally so players always see history & achievements.
    if (!client || !user) {
      const saved = this.localStore.recordMatch(safeInput);
      this.emit({
        history: this.localStore.getHistory(),
        achievements: this.localStore.getAchievements(),
      });
      return { ok: true, data: saved.newlyUnlocked };
    }

    const selfPart =
      safeInput.participants.find((p) => p.isSelf) ??
      safeInput.participants.find((p) => !p.isBot) ??
      safeInput.participants[0];

    const alreadyUnlocked = new Set<AchievementId>(this.state.achievements.map((a) => a.id));
    const newlyUnlocked = evaluateUnlockedAchievements(
      {
        mode: safeInput.mode,
        victoryMode: safeInput.victoryMode,
        rounds: safeInput.rounds,
        won: Boolean(selfPart?.isWinner),
        empireColor: selfPart?.empireColor ?? 'blue',
        battles: selfPart?.battles ?? 0,
        conquests: selfPart?.conquests ?? 0,
        eliminations: selfPart?.eliminations ?? 0,
        cardsTraded: selfPart?.cardsTraded ?? 0,
      },
      this.state.history.map((h) => ({ won: h.selfWon, empireColor: h.selfEmpireColor })),
      alreadyUnlocked
    );

    const applyOptimisticMatch = (matchId: string): void => {
      const nowIso = new Date().toISOString();
      const entry: MatchHistoryEntry = {
        id: matchId,
        roomCode: safeInput.roomCode,
        mode: safeInput.mode,
        victoryMode: safeInput.victoryMode,
        winnerName: safeInput.winnerName,
        winnerColor: safeInput.winnerColor,
        selfWon: Boolean(selfPart?.isWinner),
        selfEmpireColor: selfPart?.empireColor ?? safeInput.winnerColor,
        rounds: safeInput.rounds,
        durationSec: safeInput.durationSec,
        battles: selfPart?.battles ?? 0,
        conquests: selfPart?.conquests ?? 0,
        eliminations: selfPart?.eliminations ?? 0,
        cardsTraded: selfPart?.cardsTraded ?? 0,
        armiesLostAttacking: selfPart?.armiesLostAttacking ?? 0,
        armiesInflicted: selfPart?.armiesInflicted ?? 0,
        endedAt: nowIso,
      };
      const existingAchIds = new Set(this.state.achievements.map((a) => a.id));
      const mergedAch: UnlockedAchievement[] = [
        ...this.state.achievements,
        ...newlyUnlocked
          .filter((id) => !existingAchIds.has(id))
          .map((id) => ({ id, unlockedAt: nowIso })),
      ];
      const nextHistory = [entry, ...this.state.history.filter((h) => h.id !== matchId)].slice(0, 50);
      this.emit({ history: nextHistory, achievements: mergedAch });
    };

    // 1. Try Vercel Serverless Function /api/matches first for authoritative server persistence.
    try {
      const { data: sessionData } = await client.auth.getSession();
      const token = sessionData.session?.access_token;
      if (token) {
        const res = await fetchWithTimeout(
          '/api/matches',
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              ...safeInput,
              unlockedAchievements: newlyUnlocked,
            }),
          },
          8_000
        );
        if (res.ok) {
          const payload = (await res.json().catch(() => null)) as { matchId?: string } | null;
          if (payload?.matchId) {
            applyOptimisticMatch(payload.matchId);
          }
          await this.fetchHistoryAndAchievements(client, user.id);
          return { ok: true, data: newlyUnlocked };
        }
        console.warn('POST /api/matches retornou erro:', res.status);
      }
    } catch (err) {
      console.warn('POST /api/matches indisponível, tentando fallback Supabase RLS:', err);
    }

    // 2. Direct Supabase RLS fallback.
    const selfWon = Boolean(selfPart?.isWinner);
    const { data: insertedMatch, error: matchErr } = await client
      .from('matches')
      .insert({
        room_code: safeInput.roomCode,
        mode: safeInput.mode,
        victory_mode: safeInput.victoryMode,
        winner_name: safeInput.winnerName,
        winner_color: safeInput.winnerColor,
        winner_profile_id: selfWon ? user.id : null,
        rounds: safeInput.rounds,
        duration_sec: safeInput.durationSec,
        created_by: user.id,
      })
      .select('id')
      .single();

    if (matchErr || !insertedMatch) {
      return {
        ok: false,
        error:
          matchErr?.message ??
          'Falha ao salvar partida no Supabase. Tente novamente em instantes.',
      };
    }

    const matchId = (insertedMatch as { id: string }).id;
    const { error: partErr } = await client.from('match_participants').insert(
      safeInput.participants.map((p) => ({
        match_id: matchId,
        profile_id: p.isSelf ? user.id : null,
        seat_name: p.seatName,
        empire_color: p.empireColor,
        is_bot: p.isBot,
        is_winner: p.isWinner,
        battles: p.battles,
        conquests: p.conquests,
        eliminations: p.eliminations,
        cards_traded: p.cardsTraded,
        armies_lost_attacking: p.armiesLostAttacking,
        armies_inflicted: p.armiesInflicted,
      }))
    );

    if (partErr) {
      console.warn('Falha ao inserir estatísticas dos participantes:', partErr.message);
      return {
        ok: false,
        error: `Partida criada, mas falha ao salvar estatísticas (${partErr.message}).`,
      };
    }

    if (newlyUnlocked.length > 0) {
      const { error: achErr } = await client.from('player_achievements').upsert(
        newlyUnlocked.map((achievementId) => ({
          profile_id: user.id,
          achievement_id: achievementId,
          match_id: matchId,
        })),
        { onConflict: 'profile_id,achievement_id', ignoreDuplicates: true }
      );
      if (achErr) {
        console.warn('Falha ao salvar conquistas:', achErr.message);
      }
    }

    applyOptimisticMatch(matchId);
    await this.fetchHistoryAndAchievements(client, user.id);
    return { ok: true, data: newlyUnlocked };
  }

  async refreshHistory(): Promise<void> {
    if (!this.client || !this.authUser) {
      this.emit({
        history: this.localStore.getHistory(),
        achievements: this.localStore.getAchievements(),
      });
      return;
    }
    await this.fetchHistoryAndAchievements(this.client, this.authUser.id);
  }

  async refreshSocial(): Promise<void> {
    if (!this.client || !this.authUser) return;
    await this.fetchSocialData(this.client, this.authUser.id);
  }

  async sendFriendRequest(usernameOrCode: string): Promise<ActionResult> {
    const client = await this.ensureClient();
    const user = this.authUser;
    if (!client || !user) return { ok: false, error: 'Faça login para adicionar amigos.' };

    const raw = usernameOrCode.trim();
    if (!raw) return { ok: false, error: 'Digite um @usuario ou código FRT-XXXX.' };

    const upper = raw.toUpperCase();
    const isCode = /^(FRT|WAR)-[A-Z0-9]{4}$/.test(upper);

    try {
      // Prefer blind-hash RPC from migration 002 so profiles cannot be enumerated.
      let target: { id: string; username: string } | null = null;
      const rpcRes = await withTimeout(
        client.rpc('lookup_player_for_friend_request', { p_query: raw }),
        DEFAULT_REQUEST_TIMEOUT_MS,
        TIMEOUT_MSG
      );
      if (!rpcRes.error && Array.isArray(rpcRes.data)) {
        target = (rpcRes.data[0] as { id: string; username: string } | undefined) ?? null;
      } else {
        const query = client.from('profiles').select('id, username').limit(1);
        const { data, error } = await withTimeout(
          isCode
            ? query.eq('friend_code', upper).maybeSingle()
            : query.eq('username', sanitizeUsername(raw)).maybeSingle(),
          DEFAULT_REQUEST_TIMEOUT_MS,
          TIMEOUT_MSG
        );
        if (error) return { ok: false, error: 'Não foi possível buscar este jogador.' };
        target = data as { id: string; username: string } | null;
      }

      if (!target || !isValidUuid(target.id)) return { ok: false, error: 'Jogador não encontrado.' };
      if (target.id === user.id) return { ok: false, error: 'Você não pode adicionar a si mesmo.' };

      const already = this.state.friends.find((f) => f.profileId === target.id);
      if (already) {
        return {
          ok: false,
          error:
            already.status === 'accepted'
              ? 'Vocês já são amigos!'
              : 'Já existe uma solicitação pendente com este jogador.',
        };
      }

      const { error: insertErr } = await withTimeout(
        client.from('friendships').insert({
          requester_id: user.id,
          addressee_id: target.id,
          status: 'pending',
        }),
        DEFAULT_REQUEST_TIMEOUT_MS,
        TIMEOUT_MSG
      );

      if (insertErr) return { ok: false, error: translateAuthError(insertErr.message) };
      await this.fetchSocialData(client, user.id);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: safeErrorText(err, 'Erro ao enviar solicitação.') };
    }
  }

  async respondFriendRequest(friendshipId: string, accept: boolean): Promise<ActionResult> {
    const client = await this.ensureClient();
    const user = this.authUser;
    if (!client || !user) return { ok: false, error: 'Faça login primeiro.' };
    if (!isValidUuid(friendshipId)) return { ok: false, error: 'Solicitação inválida.' };

    try {
      const { error } = await withTimeout(
        accept
          ? client
              .from('friendships')
              .update({ status: 'accepted', updated_at: new Date().toISOString() })
              .eq('id', friendshipId)
          : client.from('friendships').delete().eq('id', friendshipId),
        DEFAULT_REQUEST_TIMEOUT_MS,
        TIMEOUT_MSG
      );

      if (error) return { ok: false, error: 'Não foi possível atualizar a solicitação.' };
      await this.fetchSocialData(client, user.id);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: safeErrorText(err, 'Erro ao responder solicitação.') };
    }
  }

  async removeFriend(friendshipId: string): Promise<ActionResult> {
    const client = await this.ensureClient();
    const user = this.authUser;
    if (!client || !user) return { ok: false, error: 'Faça login primeiro.' };
    if (!isValidUuid(friendshipId)) return { ok: false, error: 'Amizade inválida.' };

    try {
      const { error } = await withTimeout(
        client.from('friendships').delete().eq('id', friendshipId),
        DEFAULT_REQUEST_TIMEOUT_MS,
        TIMEOUT_MSG
      );
      if (error) return { ok: false, error: 'Não foi possível remover este amigo.' };
      await this.fetchSocialData(client, user.id);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: safeErrorText(err, 'Erro ao remover amigo.') };
    }
  }

  async sendRoomInvite(friendProfileId: string, roomCode: string): Promise<ActionResult> {
    const client = await this.ensureClient();
    const user = this.authUser;
    if (!client || !user) return { ok: false, error: 'Faça login primeiro.' };
    if (!isValidUuid(friendProfileId)) return { ok: false, error: 'Amigo inválido.' };

    const cleanCode = roomCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (cleanCode.length < 4) return { ok: false, error: 'Código de sala inválido.' };

    try {
      const { error } = await withTimeout(
        client.from('room_invites').insert({
          from_profile_id: user.id,
          to_profile_id: friendProfileId,
          room_code: cleanCode,
        }),
        DEFAULT_REQUEST_TIMEOUT_MS,
        TIMEOUT_MSG
      );
      if (error) return { ok: false, error: 'Não foi possível enviar o convite.' };
      return { ok: true };
    } catch (err) {
      return { ok: false, error: safeErrorText(err, 'Erro ao enviar convite.') };
    }
  }

  async dismissRoomInvite(inviteId: string): Promise<ActionResult> {
    const client = await this.ensureClient();
    const user = this.authUser;
    if (!client || !user) return { ok: false, error: 'Faça login primeiro.' };
    if (!isValidUuid(inviteId)) return { ok: false, error: 'Convite inválido.' };

    // Clear the invite immediately across every UI surface before the round-trip completes.
    this.emit({ invites: this.state.invites.filter((i) => i.id !== inviteId) });

    try {
      const { error } = await withTimeout(
        client.from('room_invites').delete().eq('id', inviteId),
        DEFAULT_REQUEST_TIMEOUT_MS,
        TIMEOUT_MSG
      );
      await this.fetchSocialData(client, user.id);
      if (error) return { ok: false, error: 'Não foi possível dispensar o convite.' };
      return { ok: true };
    } catch (err) {
      await this.fetchSocialData(client, user.id);
      return { ok: false, error: safeErrorText(err, 'Erro ao dispensar convite.') };
    }
  }

  private sendPresenceHeartbeat(force = false): void {
    if (!this.configured || !this.currentPresence) return;
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible' && !force) {
      return;
    }
    const { status, roomKey, matchMode } = this.currentPresence;
    const effectiveRoomKey =
      roomKey === 'local' ? `local:${this.presenceClientId.slice(0, 12)}` : roomKey;
    const key = `${this.authUser?.id ?? 'anon'}|${status}|${effectiveRoomKey ?? ''}|${matchMode ?? ''}`;
    if (!force && key === this.lastPresenceKey) return;
    this.lastPresenceKey = key;

    void this.ensureClient()
      .then((client) => {
        if (!client) return;
        return client.rpc('heartbeat_presence', {
          p_client_id: this.presenceClientId,
          p_status: status,
          p_room_key: effectiveRoomKey,
          p_match_mode: matchMode,
        });
      })
      .catch(() => {
        // Presence telemetry must never disrupt gameplay.
      });
  }

  reportPresence(params: {
    status: PresenceStatus;
    roomKey?: string | null;
    matchMode?: 'online' | 'local' | null;
  }): void {
    if (!this.configured) return;
    this.currentPresence = {
      status: params.status,
      roomKey: params.roomKey ?? null,
      matchMode: params.matchMode ?? null,
    };
    this.sendPresenceHeartbeat(false);

    if (this.presenceTimer === null && typeof window !== 'undefined') {
      this.presenceTimer = window.setInterval(() => {
        this.sendPresenceHeartbeat(true);
      }, 45_000);
    }
  }

  clearPresence(): void {
    if (this.presenceTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.presenceTimer);
      this.presenceTimer = null;
    }
    this.currentPresence = null;
    this.lastPresenceKey = '';
    if (!this.configured || !this.client) return;
    void this.client
      .rpc('leave_presence', { p_client_id: this.presenceClientId })
      .then(
        () => undefined,
        () => undefined
      );
  }

  reportSecurityTrap(kind: 'ui_honeypot' | 'bot_submit_burst'): void {
    if (!this.configured) return;
    void this.ensureClient()
      .then((client) => {
        if (!client) return;
        return client.rpc('report_client_trap', { p_kind: kind });
      })
      .catch(() => {
        // Security telemetry must never reveal internal state to attackers.
      });
  }

  async fetchOpsMetrics(): Promise<ActionResult<OpsDashboardMetrics>> {
    const client = await this.ensureClient();
    if (!client || !this.authUser) {
      return { ok: false, error: 'Faça login com a conta administradora.' };
    }
    try {
      const res = await withTimeout(
        client.rpc('get_ops_dashboard_metrics'),
        DEFAULT_REQUEST_TIMEOUT_MS,
        TIMEOUT_MSG
      );
      if (res.error) {
        return {
          ok: false,
          error: res.error.message || 'Acesso negado ao painel gerencial.',
        };
      }
      return { ok: true, data: parseOpsMetrics(res.data) };
    } catch (err) {
      return {
        ok: false,
        error: safeErrorText(err, 'Erro ao carregar métricas gerenciais.'),
      };
    }
  }
}

export function createSupabaseAccountAdapter(storage: StoragePort): AccountPort {
  return new SupabaseAccountAdapter(storage);
}

