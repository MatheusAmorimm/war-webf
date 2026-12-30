import type { StoragePort } from '@/application/ports/storage-port';

const SEAL_PREFIX = 'fg:s1:';
const NONCE_BYTES = 12;
const APP_SALT = 'fg-sealed-v1::global-frontier';

const utf8Encoder = new TextEncoder();
const utf8Decoder = new TextDecoder();

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i] ?? 0);
  }
  const b64 = btoa(binary);
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(input: string): Uint8Array | null {
  if (!/^[A-Za-z0-9\-_]+$/.test(input)) return null;
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  try {
    const binary = atob(padded + '='.repeat(padLen));
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      out[i] = binary.charCodeAt(i);
    }
    return out;
  } catch {
    return null;
  }
}

function getOriginContext(): string {
  try {
    if (typeof window !== 'undefined' && window.location?.origin) {
      return window.location.origin;
    }
  } catch {
    // Ignore window access errors in non-browser environments.
  }
  return 'fg-local';
}

function randomNonce(): Uint8Array {
  const nonce = new Uint8Array(NONCE_BYTES);
  try {
    if (typeof globalThis.crypto?.getRandomValues === 'function') {
      globalThis.crypto.getRandomValues(nonce);
      return nonce;
    }
  } catch {
    // Fallback below if Web Crypto is unavailable.
  }
  for (let i = 0; i < NONCE_BYTES; i += 1) {
    nonce[i] = Math.floor(Math.random() * 256);
  }
  return nonce;
}

// Fast synchronous 128-bit state seeded by origin + app salt + key + per-write CSPRNG nonce.
function createSeed(key: string, nonce: Uint8Array, saltTag: string): [number, number, number, number] {
  const seedStr = `${saltTag}|${getOriginContext()}|${APP_SALT}|${key}`;
  const seedBytes = utf8Encoder.encode(seedStr);
  let s0 = 0x9e3779b9;
  let s1 = 0x243f6a88;
  let s2 = 0xb7e15162;
  let s3 = 0x85ebca6b;

  const mixByte = (b: number) => {
    s0 = Math.imul(s0 ^ b, 0x01000193) >>> 0;
    s1 = Math.imul(s1 ^ ((s0 >>> 13) | (s0 << 19)), 0x85ebca6b) >>> 0;
    s2 = Math.imul(s2 ^ ((s1 >>> 15) | (s1 << 17)), 0xc2b2ae35) >>> 0;
    s3 = Math.imul(s3 ^ ((s2 >>> 11) | (s2 << 21)), 0x27d4eb2f) >>> 0;
  };

  for (let i = 0; i < seedBytes.length; i += 1) mixByte(seedBytes[i] ?? 0);
  for (let i = 0; i < nonce.length; i += 1) mixByte(nonce[i] ?? 0);
  mixByte(0xa5);
  mixByte(0x5a);
  return [s0 | 1, s1 | 1, s2 | 1, s3 | 1];
}

function nextWord(state: [number, number, number, number]): number {
  const t = (state[1] << 9) >>> 0;
  let r = Math.imul(state[1], 5) >>> 0;
  r = Math.imul((r << 7) | (r >>> 25), 9) >>> 0;
  state[2] ^= state[0];
  state[3] ^= state[1];
  state[1] ^= state[2];
  state[0] ^= state[3];
  state[2] ^= t;
  state[3] = ((state[3] << 11) | (state[3] >>> 21)) >>> 0;
  return r;
}

function computeMacTag(key: string, nonce: Uint8Array, cipher: Uint8Array): Uint8Array {
  const s = createSeed(key, nonce, 'mac');
  let h0 = s[0];
  let h1 = s[1];
  let h2 = s[2];
  let h3 = s[3];

  for (let i = 0; i < cipher.length; i += 1) {
    const b = cipher[i] ?? 0;
    h0 = Math.imul(h0 ^ b, 0x01000193) >>> 0;
    h1 = Math.imul(h1 ^ ((h0 >>> 7) + i), 0x85ebca6b) >>> 0;
    h2 = Math.imul(h2 ^ ((h1 >>> 11) ^ b), 0xc2b2ae35) >>> 0;
    h3 = Math.imul(h3 ^ (h2 >>> 13), 0x27d4eb2f) >>> 0;
  }

  // Final avalanche
  const finalState: [number, number, number, number] = [h0, h1, h2, h3];
  const w0 = nextWord(finalState);
  const w1 = nextWord(finalState);
  const tag = new Uint8Array(8);
  tag[0] = (w0 >>> 24) & 0xff;
  tag[1] = (w0 >>> 16) & 0xff;
  tag[2] = (w0 >>> 8) & 0xff;
  tag[3] = w0 & 0xff;
  tag[4] = (w1 >>> 24) & 0xff;
  tag[5] = (w1 >>> 16) & 0xff;
  tag[6] = (w1 >>> 8) & 0xff;
  tag[7] = w1 & 0xff;
  return tag;
}

function constantTimeEquals(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  }
  return diff === 0;
}

function xorKeystream(key: string, nonce: Uint8Array, input: Uint8Array): Uint8Array {
  const state = createSeed(key, nonce, 'enc');
  const out = new Uint8Array(input.length);
  let word = 0;
  for (let i = 0; i < input.length; i += 1) {
    if ((i & 3) === 0) {
      word = nextWord(state);
    }
    const mask = (word >>> ((i & 3) * 8)) & 0xff;
    out[i] = (input[i] ?? 0) ^ mask;
  }
  return out;
}

// Wraps a StoragePort to obfuscate values with per-write random nonces and reject any tampering.
// Note: client-side obfuscation raises the bar against casual inspection & editing in DevTools;
// authoritative security still lives on the server/database (RLS + RPCs).
export class SealedStorage implements StoragePort {
  private readonly inner: StoragePort;

  constructor(inner: StoragePort) {
    this.inner = inner;
  }

  getItem(key: string): string | null {
    const raw = this.inner.getItem(key);
    if (!raw) return null;
    if (!raw.startsWith(SEAL_PREFIX)) {
      this.inner.removeItem(key);
      return null;
    }
    const payload = raw.slice(SEAL_PREFIX.length);
    const parts = payload.split('.');
    if (parts.length !== 3) {
      this.inner.removeItem(key);
      return null;
    }
    const nonce = base64UrlToBytes(parts[0] ?? '');
    const cipher = base64UrlToBytes(parts[1] ?? '');
    const tag = base64UrlToBytes(parts[2] ?? '');
    if (!nonce || nonce.length !== NONCE_BYTES || !cipher || !tag || tag.length !== 8) {
      this.inner.removeItem(key);
      return null;
    }
    const expectedTag = computeMacTag(key, nonce, cipher);
    if (!constantTimeEquals(tag, expectedTag)) {
      this.inner.removeItem(key);
      return null;
    }
    try {
      const plainBytes = xorKeystream(key, nonce, cipher);
      return utf8Decoder.decode(plainBytes);
    } catch {
      this.inner.removeItem(key);
      return null;
    }
  }

  setItem(key: string, value: string): void {
    const nonce = randomNonce();
    const plainBytes = utf8Encoder.encode(value);
    const cipher = xorKeystream(key, nonce, plainBytes);
    const tag = computeMacTag(key, nonce, cipher);
    const envelope = `${SEAL_PREFIX}${bytesToBase64Url(nonce)}.${bytesToBase64Url(cipher)}.${bytesToBase64Url(tag)}`;
    this.inner.setItem(key, envelope);
  }

  removeItem(key: string): void {
    this.inner.removeItem(key);
  }
}

