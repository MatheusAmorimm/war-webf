import { fetchWithTimeout } from './http-client';

export const DEFAULT_STUN_SERVERS: readonly RTCIceServer[] = Object.freeze([
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
]);

export interface IceConfigResponse {
  readonly iceServers: RTCIceServer[];
  readonly turnEnabled: boolean;
}

// Fetches ephemeral TURN credentials from Vercel serverless endpoint (/api/turn-credentials).
export async function fetchIceServers(
  endpoint = '/api/turn-credentials'
): Promise<IceConfigResponse> {
  try {
    const response = await fetchWithTimeout(
      endpoint,
      { headers: { Accept: 'application/json' } },
      5_000
    );
    if (!response.ok) {
      return { iceServers: [...DEFAULT_STUN_SERVERS], turnEnabled: false };
    }
    const data = (await response.json()) as Partial<IceConfigResponse>;
    if (!Array.isArray(data.iceServers) || data.iceServers.length === 0) {
      return { iceServers: [...DEFAULT_STUN_SERVERS], turnEnabled: false };
    }
    return {
      iceServers: data.iceServers,
      turnEnabled: Boolean(data.turnEnabled),
    };
  } catch {
    return { iceServers: [...DEFAULT_STUN_SERVERS], turnEnabled: false };
  }
}
