import { describe, expect, it } from 'vitest';
import {
  buildHostPeerId,
  CLIENT_OPEN_TIMEOUT_MS,
  PEER_SIGNALING_OPEN_TIMEOUT_MS,
} from '@/infrastructure/net/peerjs-transport';
import { formatTransportError } from '@/presentation/i18n/pt-BR';

describe('PeerJS transport helpers & error localization', () => {
  it('normalizes room codes consistently when building host peer IDs', () => {
    expect(buildHostPeerId('ab12cd')).toBe('fronteira-global-AB12CD');
    expect(buildHostPeerId('  x7y9z0  ')).toBe('fronteira-global-X7Y9Z0');
  });

  it('uses cross-continent friendly signaling and WebRTC open timeouts', () => {
    expect(CLIENT_OPEN_TIMEOUT_MS).toBeGreaterThanOrEqual(10_000);
    expect(PEER_SIGNALING_OPEN_TIMEOUT_MS).toBeGreaterThanOrEqual(8_000);
  });

  it('translates PeerJS transport errors into clear pt-BR messages', () => {
    expect(formatTransportError('peer-unavailable')).toMatch(/Sala não encontrada/i);
    expect(formatTransportError('PEER-UNAVAILABLE')).toMatch(/anfitrião/i);
    expect(formatTransportError('connection-timeout')).toMatch(/Tempo limite/i);
    expect(formatTransportError('custom-error')).toBe('custom-error');
  });
});

