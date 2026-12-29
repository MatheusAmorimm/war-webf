const DEFAULT_STUN_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
];

// Vercel Serverless Function (Web Fetch API) returning ephemeral TURN credentials when configured.
export async function GET(): Promise<Response> {
  const providerUrl = process.env['TURN_PROVIDER_URL'];
  const apiKey = process.env['TURN_API_KEY'];

  const headers = {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store',
  };

  if (!providerUrl || !apiKey) {
    return new Response(
      JSON.stringify({
        iceServers: DEFAULT_STUN_SERVERS,
        turnEnabled: false,
      }),
      { status: 200, headers }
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
      return new Response(
        JSON.stringify({
          iceServers: DEFAULT_STUN_SERVERS,
          turnEnabled: false,
        }),
        { status: 200, headers }
      );
    }

    const data = (await upstream.json()) as { iceServers?: RTCIceServer[] };
    const servers = Array.isArray(data.iceServers) && data.iceServers.length > 0
      ? [...DEFAULT_STUN_SERVERS, ...data.iceServers]
      : DEFAULT_STUN_SERVERS;

    return new Response(
      JSON.stringify({
        iceServers: servers,
        turnEnabled: servers.length > DEFAULT_STUN_SERVERS.length,
      }),
      { status: 200, headers }
    );
  } catch {
    return new Response(
      JSON.stringify({
        iceServers: DEFAULT_STUN_SERVERS,
        turnEnabled: false,
      }),
      { status: 200, headers }
    );
  }
}

