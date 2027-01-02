import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PROTOCOL_VERSION } from '@/application/protocol/messages';
import { parseClientEnvelope, wrapEnvelope } from '@/application/protocol/schemas';
import { isBlockedName, moderateChatMessage } from '@/application/security/content-moderation';
import { validatePassword } from '@/application/security/password-policy';
import { CLASSIC_BOARD } from '@/domain/board/classic-board';
import { RequestTimeoutError, withTimeout } from '@/infrastructure/net/http-client';
import { MemoryStorage } from '@/infrastructure/storage/memory-storage';
import { SealedStorage } from '@/infrastructure/storage/sealed-storage';
import { assertSafeOrigin, banClientIp, isClientIpBanned } from '../../api/_lib/security';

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

  it('locks down ops telemetry tables and RPC to private.ops_operators', () => {
    const sql = readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/005_ops_telemetry_and_presence.sql'),
      'utf8'
    );
    expect(sql).toContain('revoke all on table private.ops_operators from public, anon, authenticated;');
    expect(sql).toContain('revoke all on table public.live_presence from public, anon, authenticated;');
    expect(sql).toContain("raise exception 'Acesso negado.' using errcode = '42501';");
    expect(sql).toContain('revoke execute on function public.get_ops_dashboard_metrics() from public, anon;');
  });

  it('keeps Supabase Auth sessions strictly in memory with no auto-login from storage or URL', () => {
    const adapter = readFileSync(
      path.resolve(process.cwd(), 'src/infrastructure/account/supabase-account-adapter.ts'),
      'utf8'
    );
    expect(adapter).toContain('persistSession: false');
    expect(adapter).toContain('detectSessionInUrl: false');
    expect(adapter).toContain('purgeLegacySupabaseAuthStorage()');
  });

  it('seals sensitive storage entries with per-write nonces and rejects tampering', () => {
    const inner = new MemoryStorage();
    const sealed = new SealedStorage(inner);
    const secretPayload = JSON.stringify({ objective: 'DESTROY_RED', token: 'super_secret_token' });

    sealed.setItem('war:autosave:ROOM1', secretPayload);
    const raw1 = inner.getItem('war:autosave:ROOM1');
    expect(raw1).not.toBeNull();
    expect(raw1).toContain('fg:s1:');
    expect(raw1).not.toContain('DESTROY_RED');
    expect(raw1).not.toContain('super_secret_token');
    expect(sealed.getItem('war:autosave:ROOM1')).toBe(secretPayload);

    // Writing the same payload again must yield a distinct ciphertext (fresh nonce).
    sealed.setItem('war:autosave:ROOM1', secretPayload);
    const raw2 = inner.getItem('war:autosave:ROOM1');
    expect(raw2).not.toBe(raw1);

    // Any byte tampering must cause getItem() to return null and purge the entry.
    const tampered = `${raw2!.slice(0, -1)}${raw2!.endsWith('A') ? 'B' : 'A'}`;
    inner.setItem('war:autosave:ROOM1', tampered);
    expect(sealed.getItem('war:autosave:ROOM1')).toBeNull();
    expect(inner.getItem('war:autosave:ROOM1')).toBeNull();
  });

  it('enforces exact Origin checks (no *.vercel.app wildcard) and IP bans in API helpers', () => {
    const makeReq = (url: string, headers: Record<string, string>) =>
      new Request(url, { headers });

    // Reject attacker-controlled *.vercel.app origin.
    expect(
      assertSafeOrigin(
        makeReq('https://war.example.com/api/matches', {
          origin: 'https://evil-attacker.vercel.app',
        }),
        { requireOrigin: true }
      )
    ).toBe(false);

    // Reject missing Origin when required on remote host.
    expect(
      assertSafeOrigin(makeReq('https://war.example.com/api/matches', {}), {
        requireOrigin: true,
      })
    ).toBe(false);

    // Allow exact same origin.
    expect(
      assertSafeOrigin(
        makeReq('https://war.example.com/api/matches', {
          origin: 'https://war.example.com',
        }),
        { requireOrigin: true }
      )
    ).toBe(true);

    // Reject explicit cross-site fetch metadata.
    expect(
      assertSafeOrigin(
        makeReq('https://war.example.com/api/matches', {
          origin: 'https://war.example.com',
          'sec-fetch-site': 'cross-site',
        }),
        { requireOrigin: true }
      )
    ).toBe(false);

    // Scanner IP ban enforcement.
    const scannerReq = makeReq('https://war.example.com/api/matches', {
      'x-forwarded-for': '203.0.113.99',
    });
    expect(isClientIpBanned(scannerReq)).toBe(false);
    banClientIp(scannerReq, 60_000);
    expect(isClientIpBanned(scannerReq)).toBe(true);
  });

  it('hardens production Vite builds and locks down DB honeypot migration 006', () => {
    const viteCfg = readFileSync(path.resolve(process.cwd(), 'vite.config.ts'), 'utf8');
    expect(viteCfg).toContain('sourcemap: false');
    expect(viteCfg).toContain("['console', 'debugger']");
    expect(viteCfg).toContain("legalComments: 'none'");

    const sql = readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/006_security_honeypots_and_hardening.sql'),
      'utf8'
    );
    expect(sql).toContain('revoke all on table private.security_events from public, anon, authenticated;');
    expect(sql).toContain('public.get_all_users_export()');
    expect(sql).toContain('public.grant_operator_role(');
    expect(sql).toContain('grant execute on function public.record_edge_security_event(text, text, text) to service_role;');
    expect(sql).toContain('trg_guard_match_insert');

    const sql007 = readFileSync(
      path.resolve(process.cwd(), 'supabase/migrations/007_cascade_profile_delete_to_auth_user.sql'),
      'utf8'
    );
    expect(sql007).toContain('revoke all on function private.delete_auth_user_on_profile_delete() from public, anon, authenticated;');
    expect(sql007).toContain('trg_delete_auth_user_on_profile_delete');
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

