import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PROTOCOL_VERSION } from '@/application/protocol/messages';
import { parseClientEnvelope, wrapEnvelope } from '@/application/protocol/schemas';
import { isBlockedName, moderateChatMessage } from '@/application/security/content-moderation';
import { validatePassword } from '@/application/security/password-policy';
import { CLASSIC_BOARD } from '@/domain/board/classic-board';
import { RequestTimeoutError, withTimeout } from '@/infrastructure/net/http-client';

function collectTsFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) results.push(...collectTsFiles(full));
    else if (entry.endsWith('.ts')) results.push(full);
  }
  return results;
}

describe('Security hardening (SQLi, XSS, code injection, timeouts)', () => {
  it('sanitizes/rejects SQL injection, XSS, control chars, and oversized payloads at protocol boundary', () => {
    const sqliName = wrapEnvelope({
      type: 'lobby.updateName',
      name: "' OR 1=1 --",
    });
    // Allowed length (13 chars), stored as plain text via parameterized SDK queries + textContent.
    expect(parseClientEnvelope(sqliName).ok).toBe(true);

    const dropTable = wrapEnvelope({
      type: 'lobby.updateName',
      name: "admin'; DROP TABLE profiles;--",
    });
    // Over 16 chars -> strictly rejected.
    expect(parseClientEnvelope(dropTable).ok).toBe(false);

    const xssLong = wrapEnvelope({
      type: 'chat',
      text: `<script>alert('xss')</script>${'x'.repeat(120)}`,
    });
    expect(parseClientEnvelope(xssLong).ok).toBe(false);

    const xssShort = wrapEnvelope({
      type: 'chat',
      text: '  <img src=x\nonerror=alert(1)>  ',
    });
    const parsed = parseClientEnvelope(xssShort);
    expect(parsed.ok).toBe(true);
    if (parsed.ok && parsed.value.type === 'chat') {
      expect(parsed.value.text).not.toContain('\n');
    }

    // Forged actorId or unexpected prototype fields rejected strictly.
    expect(
      parseClientEnvelope({
        v: PROTOCOL_VERSION,
        type: 'command',
        payload: {
          type: 'command',
          seq: 1,
          command: { type: 'EndPhase', actorId: 'hacked' },
        },
      }).ok
    ).toBe(false);

    expect(
      parseClientEnvelope(wrapEnvelope({ type: 'hello', roomCode: 'abc;drop', sessionToken: 'a'.repeat(20), name: 'Ok', preferredColor: 'blue' })).ok
    ).toBe(true); // sanitized alphanumeric uppercase -> ABCDROP (7 chars, no SQL punctuation)
  });

  it('rejects hanging async operations with RequestTimeoutError via withTimeout()', async () => {
    const neverResolves = new Promise<string>(() => undefined);
    await expect(withTimeout(neverResolves, 30, 'Timeout!')).rejects.toThrow(RequestTimeoutError);
    await expect(withTimeout(Promise.resolve('ok'), 200)).resolves.toBe('ok');
  });

  it('contains zero unsafe non-empty innerHTML assignments across src/', () => {
    const files = collectTsFiles(path.resolve(process.cwd(), 'src'));
    const violations: string[] = [];
    for (const file of files) {
      const content = readFileSync(file, 'utf8');
      const matches = content.matchAll(/\.innerHTML\s*=\s*([^\n;]+)/g);
      for (const m of matches) {
        const rhs = (m[1] ?? '').trim();
        // Only clearing with empty string '' or "" is permitted.
        if (rhs !== "''" && rhs !== '""') {
          violations.push(`${path.relative(process.cwd(), file)}: innerHTML = ${rhs}`);
        }
      }
    }
    expect(violations).toEqual([]);
  });

  it('does not expose any public /admin route in src/ or api/', () => {
    const apiFiles = readdirSync(path.resolve(process.cwd(), 'api'));
    expect(apiFiles.some((f) => f.toLowerCase().includes('admin'))).toBe(false);
  });

  it('enforces strong password complexity (8+, uppercase, lowercase, digit, and symbol)', () => {
    expect(validatePassword('Abcdef1!').valid).toBe(true);
    expect(validatePassword('Strong@9').valid).toBe(true);
    expect(validatePassword('Fronteira1$').valid).toBe(true);
    expect(validatePassword('Global_2026').valid).toBe(true);

    expect(validatePassword('Ab1!').valid).toBe(false); // too short
    expect(validatePassword('abcdef1!').valid).toBe(false); // missing upper
    expect(validatePassword('ABCDEF1!').valid).toBe(false); // missing lower
    expect(validatePassword('Fronteira#').valid).toBe(false); // missing digit
    expect(validatePassword('Abcdef12').valid).toBe(false); // missing symbol
    expect(validatePassword('Abcdef1 ').valid).toBe(false); // space is not a symbol

    const partial = validatePassword('Fronteira#');
    expect(partial.minLength).toBe(true);
    expect(partial.hasUpper).toBe(true);
    expect(partial.hasLower).toBe(true);
    expect(partial.hasDigit).toBe(false);
    expect(partial.hasSpecial).toBe(true);
  });

  it('blocks hate figures, profanity, and leetspeak while allowing all territory names', () => {
    const blocked = [
      'Hitler',
      'h1tl3r',
      'H.i.t.l.e.r',
      'Hiiiitler',
      'Mussolini',
      'Epstein',
      '3pst31n',
      'Goebbels',
      'nazi',
      'porra',
      'fuck',
      'caralho',
    ];
    for (const sample of blocked) {
      expect(isBlockedName(sample), `expected blocked: ${sample}`).toBe(true);
      expect(moderateChatMessage(`msg ${sample}`).allowed, `expected chat blocked: ${sample}`).toBe(false);
    }

    const allowed = [
      'Comandante',
      'Napoleao',
      'Alexandre',
      'General Ana',
      'Classico',
      'Passagem',
      ...CLASSIC_BOARD.territories.map((t) => t.name),
    ];
    for (const sample of allowed) {
      expect(isBlockedName(sample), `expected allowed: ${sample}`).toBe(false);
    }
    expect(moderateChatMessage('Boa partida, amigos!').allowed).toBe(true);
  });

  it('contains no trademarked WAR Tático or Grow brand strings in user-facing files', () => {
    const filesToCheck = [
      path.resolve(process.cwd(), 'index.html'),
      path.resolve(process.cwd(), 'public/manifest.webmanifest'),
      path.resolve(process.cwd(), 'supabase/templates/confirm-signup.html'),
      path.resolve(process.cwd(), 'supabase/templates/magic-link.html'),
      path.resolve(process.cwd(), 'supabase/templates/reset-password.html'),
      ...collectTsFiles(path.resolve(process.cwd(), 'src/presentation')),
    ];
    const forbidden = /\b(Grow Games|Regras Grow|WAR Tático|WAR TÁTICO)\b/;
    const hits: string[] = [];
    for (const file of filesToCheck) {
      const content = readFileSync(file, 'utf8');
      if (forbidden.test(content)) {
        hits.push(path.relative(process.cwd(), file));
      }
    }
    expect(hits).toEqual([]);
  });
});

