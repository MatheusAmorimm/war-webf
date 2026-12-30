import { banClientIp, hashClientIp, secureJsonResponse } from './_lib/security';

const TARPIT_DELAY_MS = 600;
const BAN_DURATION_MS = 30 * 60_000;

async function handleTrap(request: Request): Promise<Response> {
  banClientIp(request, BAN_DURATION_MS);

  const supabaseUrl = process.env['SUPABASE_URL']?.replace(/\/+$/, '');
  const serviceRoleKey = process.env['SUPABASE_SERVICE_ROLE_KEY'];
  const ua = (request.headers.get('user-agent') ?? 'unknown').slice(0, 80);
  let path = '/unknown';
  try {
    path = new URL(request.url).pathname.slice(0, 80);
  } catch {
    // Keep default path label.
  }

  if (supabaseUrl && serviceRoleKey) {
    try {
      const ipHash = await hashClientIp(request);
      await fetch(`${supabaseUrl}/rest/v1/rpc/record_edge_security_event`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${serviceRoleKey}`,
          apikey: serviceRoleKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          p_event_type: 'honeypot_edge_route',
          p_ip_hash: ipHash,
          p_detail: `${request.method} ${path} | ${ua}`,
        }),
        signal: AbortSignal.timeout(2_000),
      });
    } catch {
      // Telemetry must never leak stack traces or internal configuration.
    }
  }

  await new Promise((resolve) => setTimeout(resolve, TARPIT_DELAY_MS));
  return secureJsonResponse({ error: 'Not Found' }, 404);
}

// Honeypot canary endpoint catching automated scanners probing decoy routes.
export async function GET(request: Request): Promise<Response> {
  return handleTrap(request);
}

export async function POST(request: Request): Promise<Response> {
  return handleTrap(request);
}

export async function PUT(request: Request): Promise<Response> {
  return handleTrap(request);
}

export async function DELETE(request: Request): Promise<Response> {
  return handleTrap(request);
}

export async function HEAD(request: Request): Promise<Response> {
  return handleTrap(request);
}

