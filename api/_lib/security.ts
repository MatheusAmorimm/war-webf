// Shared serverless security helpers: sliding-window rate limiter, IP bans, strict origin checks, and headers.

const rateBuckets = new Map<string, number[]>();
const bannedIps = new Map<string, number>();
const MAX_BUCKETS = 4096;

function getClientIp(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  return request.headers.get('x-real-ip')?.trim() ?? 'unknown';
}

export async function hashClientIp(request: Request): Promise<string> {
  const ip = getClientIp(request);
  const salt = process.env['SUPABASE_SERVICE_ROLE_KEY']?.slice(0, 16) ?? 'fg-edge-salt';
  const encoded = new TextEncoder().encode(`${salt}:${ip}`);
  const digest = await crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 32);
}

export function banClientIp(request: Request, durationMs = 30 * 60_000): void {
  const ip = getClientIp(request);
  if (ip === 'unknown') return;
  if (bannedIps.size > MAX_BUCKETS) bannedIps.clear();
  bannedIps.set(ip, Date.now() + durationMs);
}

export function isClientIpBanned(request: Request): boolean {
  const ip = getClientIp(request);
  if (ip === 'unknown') return false;
  const expiresAt = bannedIps.get(ip);
  if (!expiresAt) return false;
  if (Date.now() > expiresAt) {
    bannedIps.delete(ip);
    return false;
  }
  return true;
}

export function checkRateLimit(
  request: Request,
  bucket: string,
  maxRequests: number,
  windowMs: number
): boolean {
  const now = Date.now();
  const key = `${bucket}:${getClientIp(request)}`;

  // Bound memory usage across bursts of distinct IPs.
  if (rateBuckets.size > MAX_BUCKETS) {
    rateBuckets.clear();
  }

  const timestamps = rateBuckets.get(key) ?? [];
  const fresh = timestamps.filter((ts) => now - ts < windowMs);
  if (fresh.length >= maxRequests) {
    rateBuckets.set(key, fresh);
    return false;
  }
  fresh.push(now);
  rateBuckets.set(key, fresh);
  return true;
}

function getAllowedOrigins(): Set<string> {
  const raw = process.env['ALLOWED_ORIGINS'] ?? '';
  const set = new Set<string>();
  for (const part of raw.split(',')) {
    const trimmed = part.trim().toLowerCase();
    if (!trimmed) continue;
    try {
      set.add(new URL(trimmed).host.toLowerCase());
    } catch {
      set.add(trimmed);
    }
  }
  return set;
}

export function assertSafeOrigin(
  request: Request,
  options?: { requireOrigin?: boolean }
): boolean {
  const fetchSite = request.headers.get('sec-fetch-site')?.toLowerCase();
  if (fetchSite === 'cross-site') return false;

  let requestHost = '';
  try {
    requestHost = new URL(request.url).host.toLowerCase();
  } catch {
    return false;
  }

  const origin = request.headers.get('origin');
  if (!origin) {
    if (!options?.requireOrigin) return true;
    if (fetchSite === 'same-origin') return true;
    return requestHost.startsWith('localhost') || requestHost.startsWith('127.0.0.1');
  }

  try {
    const originHost = new URL(origin).host.toLowerCase();
    if (originHost === requestHost) return true;
    return getAllowedOrigins().has(originHost);
  } catch {
    return false;
  }
}

export function secureJsonResponse(
  body: unknown,
  status: number,
  extraHeaders?: Record<string, string>
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'Strict-Transport-Security': 'max-age=63072000; includeSubDomains; preload',
      ...extraHeaders,
    },
  });
}

export function isCleanServerName(raw: string): boolean {
  const norm = raw
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/0/g, 'o')
    .replace(/1/g, 'i')
    .replace(/3/g, 'e')
    .replace(/4/g, 'a')
    .replace(/5/g, 's')
    .replace(/7/g, 't')
    .replace(/8/g, 'b')
    .replace(/@/g, 'a')
    .replace(/[^a-z]/g, '');

  return !/(hitler|mussolini|epstein|goebbels|himmler|mengele|eichmann|heydrich|binladen|nazista|nazismo|neonazi|gestapo|suastica|swastika|holocaust|kuklux|thirdreich|terceiroreich|stalin|polpot|pinochet|pedofil|pedoph|estupr|rapist|zoofil|filhodaputa|motherfucker)/.test(
    norm
  );
}

