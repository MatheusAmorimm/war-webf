import {
  assertSafeOrigin,
  checkRateLimit,
  isClientIpBanned,
  secureJsonResponse,
} from './_lib/security';

const UPSTREAM_TIMEOUT_MS = 8_000;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// LGPD Art. 18(VI): Right to erasure — permanently deletes auth user and cascades all profile/game data.
export async function POST(request: Request): Promise<Response> {
  if (isClientIpBanned(request)) {
    return secureJsonResponse({ ok: false, error: 'Acesso bloqueado.' }, 403);
  }
  if (!assertSafeOrigin(request, { requireOrigin: true })) {
    return secureJsonResponse({ ok: false, error: 'Origem não permitida.' }, 403);
  }
  if (!checkRateLimit(request, 'account-delete', 5, 60_000)) {
    return secureJsonResponse({ ok: false, error: 'Muitas tentativas. Aguarde um minuto.' }, 429);
  }

  const supabaseUrl = process.env['SUPABASE_URL']?.replace(/\/+$/, '');
  const serviceRoleKey = process.env['SUPABASE_SERVICE_ROLE_KEY'];
  if (!supabaseUrl || !serviceRoleKey) {
    return secureJsonResponse({ ok: false, error: 'Serviço indisponível.' }, 503);
  }

  const authHeader = request.headers.get('authorization');
  if (!authHeader?.toLowerCase().startsWith('bearer ')) {
    return secureJsonResponse({ ok: false, error: 'Não autorizado.' }, 401);
  }
  const token = authHeader.slice(7).trim();
  if (!token || token.length > 4096) {
    return secureJsonResponse({ ok: false, error: 'Não autorizado.' }, 401);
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
      return secureJsonResponse({ ok: false, error: 'Sessão inválida ou expirada.' }, 401);
    }
    const userData = (await userRes.json()) as { id?: string };
    if (!userData.id || !UUID_REGEX.test(userData.id)) {
      return secureJsonResponse({ ok: false, error: 'Sessão inválida.' }, 401);
    }
    userId = userData.id;
  } catch {
    return secureJsonResponse({ ok: false, error: 'Tempo limite ao validar sessão.' }, 504);
  }

  try {
    const deleteRes = await fetch(`${supabaseUrl}/auth/v1/admin/users/${userId}`, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${serviceRoleKey}`,
        apikey: serviceRoleKey,
      },
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    if (!deleteRes.ok) {
      return secureJsonResponse({ ok: false, error: 'Não foi possível excluir a conta.' }, 502);
    }
    return secureJsonResponse({ ok: true }, 200);
  } catch {
    return secureJsonResponse({ ok: false, error: 'Tempo limite ao excluir conta.' }, 504);
  }
}

