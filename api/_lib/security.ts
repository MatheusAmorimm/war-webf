// Shared serverless security helpers: sliding-window rate limiter, origin verification, and strict headers.

const rateBuckets = new Map<string, number[]>();
const MAX_BUCKETS = 4096;

function getClientIp(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  return request.headers.get('x-real-ip')?.trim() ?? 'unknown';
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

export function assertSafeOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (!origin) return true;
  try {
    const originHost = new URL(origin).host.toLowerCase();
    const requestHost = new URL(request.url).host.toLowerCase();
    if (originHost === requestHost) return true;
    return originHost.endsWith('.vercel.app');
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

