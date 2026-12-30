import {
  assertSafeOrigin,
  checkRateLimit,
  isClientIpBanned,
  secureJsonResponse,
} from './_lib/security';

const DEFAULT_STUN_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

// Vercel Serverless Function (Web Fetch API) returning ephemeral TURN credentials when configured.
export async function GET(request: Request): Promise<Response> {
  if (isClientIpBanned(request)) {
    return secureJsonResponse({ iceServers: DEFAULT_STUN_SERVERS, turnEnabled: false }, 403);
  }
  if (!assertSafeOrigin(request)) {
    return secureJsonResponse({ iceServers: DEFAULT_STUN_SERVERS, turnEnabled: false }, 403);
  }
  if (!checkRateLimit(request, 'turn', 30, 60_000)) {
    return secureJsonResponse({ iceServers: DEFAULT_STUN_SERVERS, turnEnabled: false }, 429);
  }

  const providerUrl = process.env['TURN_PROVIDER_URL'];
  const apiKey = process.env['TURN_API_KEY'];

  if (!providerUrl || !apiKey) {
    return secureJsonResponse(
      {
        iceServers: DEFAULT_STUN_SERVERS,
        turnEnabled: false,
      },
      200
    );
  }

  try {
    const upstream = await fetch(providerUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ ttl: 3600 }),
      signal: AbortSignal.timeout(5_000),
    });

    if (!upstream.ok) {
      return secureJsonResponse(
        {
          iceServers: DEFAULT_STUN_SERVERS,
          turnEnabled: false,
        },
        200
      );
    }

    const data = (await upstream.json()) as { iceServers?: RTCIceServer[] };
    const servers = Array.isArray(data.iceServers) && data.iceServers.length > 0
      ? [...DEFAULT_STUN_SERVERS, ...data.iceServers]
      : DEFAULT_STUN_SERVERS;

    return secureJsonResponse(
      {
        iceServers: servers,
        turnEnabled: servers.length > DEFAULT_STUN_SERVERS.length,
      },
      200
    );
  } catch {
    return secureJsonResponse(
      {
        iceServers: DEFAULT_STUN_SERVERS,
        turnEnabled: false,
      },
      200
    );
  }
}

