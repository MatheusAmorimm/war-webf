import { z } from 'zod';
import {
  assertSafeOrigin,
  checkRateLimit,
  isCleanServerName,
  isClientIpBanned,
  secureJsonResponse,
} from './_lib/security';

const MAX_BODY_BYTES = 32_768;
const UPSTREAM_TIMEOUT_MS = 8_000;

const armyColorSchema = z.enum([
  'orange',
  'blue',
  'brown',
  'purple',
  'green',
  'red',
  'white',
  'yellow',
]);

const participantSchema = z.object({
  seatName: z.string().trim().min(1).max(16),
  empireColor: armyColorSchema,
  isBot: z.boolean(),
  isWinner: z.boolean(),
  isSelf: z.boolean(),
  battles: z.number().int().min(0).max(5000),
  conquests: z.number().int().min(0).max(5000),
  eliminations: z.number().int().min(0).max(10),
  cardsTraded: z.number().int().min(0).max(500),
  armiesLostAttacking: z.number().int().min(0).max(50000),
  armiesInflicted: z.number().int().min(0).max(50000),
});

const matchPayloadSchema = z
  .object({
    roomCode: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{4,12}$/).nullable(),
    mode: z.enum(['online', 'local']),
    victoryMode: z.enum(['objective', 'domination']),
    winnerName: z.string().trim().min(1).max(16),
    winnerColor: armyColorSchema,
    rounds: z.number().int().min(1).max(5000),
    durationSec: z.number().int().min(0).max(86400),
    participants: z.array(participantSchema).min(2).max(6),
    unlockedAchievements: z.array(z.string().trim().regex(/^[a-z0-9_]{1,48}$/)).max(24),
  })
  .strict();

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function jsonResponse(body: unknown, status: number): Response {
  return secureJsonResponse(body, status);
}

// Vercel Serverless Function (Web Fetch API) for authoritative match & achievement recording.
export async function POST(request: Request): Promise<Response> {
  if (isClientIpBanned(request)) {
    return jsonResponse({ ok: false, error: 'Acesso bloqueado.' }, 403);
  }
  if (!assertSafeOrigin(request, { requireOrigin: true })) {
    return jsonResponse({ ok: false, error: 'Origem não permitida.' }, 403);
  }
  if (!checkRateLimit(request, 'matches', 20, 60_000)) {
    return jsonResponse({ ok: false, error: 'Muitas requisições. Aguarde.' }, 429);
  }

  const supabaseUrl = process.env['SUPABASE_URL']?.replace(/\/+$/, '');
  const serviceRoleKey = process.env['SUPABASE_SERVICE_ROLE_KEY'];
  if (!supabaseUrl || !serviceRoleKey) {
    return jsonResponse({ ok: false, error: 'Serviço indisponível.' }, 503);
  }

  const contentType = request.headers.get('content-type') ?? '';
  if (!contentType.toLowerCase().includes('application/json')) {
    return jsonResponse({ ok: false, error: 'Formato inválido.' }, 415);
  }

  const contentLen = Number(request.headers.get('content-length') ?? '0');
  if (Number.isFinite(contentLen) && contentLen > MAX_BODY_BYTES) {
    return jsonResponse({ ok: false, error: 'Requisição muito grande.' }, 413);
  }

  const authHeader = request.headers.get('authorization');
  if (!authHeader?.toLowerCase().startsWith('bearer ')) {
    return jsonResponse({ ok: false, error: 'Não autorizado.' }, 401);
  }
  const token = authHeader.slice(7).trim();
  if (!token || token.length > 4096) {
    return jsonResponse({ ok: false, error: 'Não autorizado.' }, 401);
  }

  let rawText: string;
  try {
    rawText = await request.text();
  } catch {
    return jsonResponse({ ok: false, error: 'Corpo inválido.' }, 400);
  }
  if (rawText.length > MAX_BODY_BYTES) {
    return jsonResponse({ ok: false, error: 'Requisição muito grande.' }, 413);
  }

  let rawBody: unknown;
  try {
    rawBody = JSON.parse(rawText);
  } catch {
    return jsonResponse({ ok: false, error: 'JSON inválido.' }, 400);
  }

  const parsed = matchPayloadSchema.safeParse(rawBody);
  if (!parsed.success) {
    return jsonResponse({ ok: false, error: 'Dados da partida inválidos.' }, 400);
  }

  let userId: string;
  try {
    const userRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: serviceRoleKey,
      },
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    if (!userRes.ok) {
      return jsonResponse({ ok: false, error: 'Sessão inválida ou expirada.' }, 401);
    }
    const userData = (await userRes.json()) as { id?: string };
    if (!userData.id || !UUID_REGEX.test(userData.id)) {
      return jsonResponse({ ok: false, error: 'Sessão inválida.' }, 401);
    }
    userId = userData.id;
  } catch {
    return jsonResponse({ ok: false, error: 'Tempo limite ao validar sessão.' }, 504);
  }

  const payload = parsed.data;
  const safeWinnerName = isCleanServerName(payload.winnerName) ? payload.winnerName : 'Comandante';
  const selfWon = payload.participants.some((p) => p.isSelf && p.isWinner);
  const restHeaders = {
    Authorization: `Bearer ${serviceRoleKey}`,
    apikey: serviceRoleKey,
    'Content-Type': 'application/json',
    Prefer: 'return=representation',
  };

  try {
    const matchRes = await fetch(`${supabaseUrl}/rest/v1/matches`, {
      method: 'POST',
      headers: restHeaders,
      body: JSON.stringify({
        room_code: payload.roomCode,
        mode: payload.mode,
        victory_mode: payload.victoryMode,
        winner_name: safeWinnerName,
        winner_color: payload.winnerColor,
        winner_profile_id: selfWon ? userId : null,
        rounds: payload.rounds,
        duration_sec: payload.durationSec,
        created_by: userId,
      }),
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });

    if (!matchRes.ok) {
      return jsonResponse({ ok: false, error: 'Falha ao salvar partida.' }, 502);
    }

    const inserted = (await matchRes.json()) as Array<{ id: string }>;
    const matchId = inserted[0]?.id;
    if (!matchId || !UUID_REGEX.test(matchId)) {
      return jsonResponse({ ok: false, error: 'Falha ao salvar partida.' }, 502);
    }

    const participantsBody = payload.participants.map((p) => ({
      match_id: matchId,
      profile_id: p.isSelf ? userId : null,
      seat_name: isCleanServerName(p.seatName) ? p.seatName : 'Jogador',
      empire_color: p.empireColor,
      is_bot: p.isBot,
      is_winner: p.isWinner,
      battles: p.battles,
      conquests: p.conquests,
      eliminations: p.eliminations,
      cards_traded: p.cardsTraded,
      armies_lost_attacking: p.armiesLostAttacking,
      armies_inflicted: p.armiesInflicted,
    }));

    const participantsRes = await fetch(`${supabaseUrl}/rest/v1/match_participants`, {
      method: 'POST',
      headers: { ...restHeaders, Prefer: 'return=minimal' },
      body: JSON.stringify(participantsBody),
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    if (!participantsRes.ok) {
      return jsonResponse({ ok: false, error: 'Falha ao salvar estatísticas dos jogadores.' }, 502);
    }

    if (payload.unlockedAchievements.length > 0) {
      const achBody = payload.unlockedAchievements.map((achievementId) => ({
        profile_id: userId,
        achievement_id: achievementId,
        match_id: matchId,
      }));
      const achRes = await fetch(
        `${supabaseUrl}/rest/v1/player_achievements?on_conflict=profile_id,achievement_id`,
        {
          method: 'POST',
          headers: { ...restHeaders, Prefer: 'resolution=ignore-duplicates,return=minimal' },
          body: JSON.stringify(achBody),
          signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
        }
      );
      if (!achRes.ok) {
        console.warn('Falha ao registrar conquistas da partida:', achRes.status);
      }
    }

    return jsonResponse({ ok: true, matchId }, 200);
  } catch {
    return jsonResponse({ ok: false, error: 'Tempo limite ao salvar partida.' }, 504);
  }
}
