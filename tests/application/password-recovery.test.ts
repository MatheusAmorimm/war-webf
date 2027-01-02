import { describe, expect, it } from 'vitest';
import { parseAuthCallbackFromUrl } from '@/application/security/auth-recovery';
import { SupabaseAccountAdapter } from '@/infrastructure/account/supabase-account-adapter';
import { MemoryStorage } from '@/infrastructure/storage/memory-storage';

describe('parseAuthCallbackFromUrl', () => {
  it('extracts implicit recovery session tokens from URL hash', () => {
    const parsed = parseAuthCallbackFromUrl(
      '',
      '#access_token=acc-123&refresh_token=ref-456&type=recovery'
    );
    expect(parsed).toEqual({
      roomCode: null,
      confirmedEmail: false,
      recoveryToken: {
        kind: 'session_tokens',
        accessToken: 'acc-123',
        refreshToken: 'ref-456',
      },
      recoveryErrorCode: null,
    });
  });

  it('extracts recovery token_hash from query or hash', () => {
    expect(parseAuthCallbackFromUrl('?token_hash=hash-q&type=recovery', '')).toEqual({
      roomCode: null,
      confirmedEmail: false,
      recoveryToken: { kind: 'token_hash', tokenHash: 'hash-q' },
      recoveryErrorCode: null,
    });

    expect(parseAuthCallbackFromUrl('', '#token_hash=hash-h&type=recovery')).toEqual({
      roomCode: null,
      confirmedEmail: false,
      recoveryToken: { kind: 'token_hash', tokenHash: 'hash-h' },
      recoveryErrorCode: null,
    });
  });

  it('reports expired_or_invalid when error params are present without recovery token', () => {
    const parsed = parseAuthCallbackFromUrl('', '#error=access_denied&error_code=otp_expired');
    expect(parsed).toEqual({
      roomCode: null,
      confirmedEmail: false,
      recoveryToken: null,
      recoveryErrorCode: 'expired_or_invalid',
    });
  });

  it('detects signup email confirmation and ignores unrelated errors', () => {
    const parsed = parseAuthCallbackFromUrl('', '#access_token=tok&type=signup');
    expect(parsed).toEqual({
      roomCode: null,
      confirmedEmail: true,
      recoveryToken: null,
      recoveryErrorCode: null,
    });
  });

  it('extracts valid 6-char room codes and rejects invalid ones', () => {
    expect(parseAuthCallbackFromUrl('?room=abc123', '').roomCode).toBe('ABC123');
    expect(parseAuthCallbackFromUrl('?room=ab', '').roomCode).toBeNull();
    expect(parseAuthCallbackFromUrl('?room=ABCDEFG', '').roomCode).toBeNull();
  });

  it('returns empty defaults for an empty URL', () => {
    expect(parseAuthCallbackFromUrl('', '')).toEqual({
      roomCode: null,
      confirmedEmail: false,
      recoveryToken: null,
      recoveryErrorCode: null,
    });
  });
});

describe('SupabaseAccountAdapter password methods (unconfigured mode)', () => {
  it('defaults passwordRecoveryPending to false and fails gracefully without Supabase', async () => {
    const adapter = new SupabaseAccountAdapter(new MemoryStorage());
    expect(adapter.getState().passwordRecoveryPending).toBe(false);

    const invalidEmail = await adapter.requestPasswordReset({ email: 'not-an-email' });
    expect(invalidEmail.ok).toBe(false);

    const resetReq = await adapter.requestPasswordReset({ email: 'player@example.com' });
    expect(resetReq.ok).toBe(false);

    const beginRes = await adapter.beginPasswordRecovery({
      kind: 'token_hash',
      tokenHash: 'abc',
    });
    expect(beginRes.ok).toBe(false);
    expect(adapter.getState().passwordRecoveryPending).toBe(false);

    const completeWeak = await adapter.completePasswordRecovery({ newPassword: 'weak' });
    expect(completeWeak.ok).toBe(false);

    const completeNoSession = await adapter.completePasswordRecovery({
      newPassword: 'Strong@Password1',
    });
    expect(completeNoSession.ok).toBe(false);

    const changeRes = await adapter.changePassword({
      currentPassword: 'Old@Password1',
      newPassword: 'New@Password2',
    });
    expect(changeRes.ok).toBe(false);

    await expect(adapter.cancelPasswordRecovery()).resolves.toBeUndefined();
    expect(adapter.getState().passwordRecoveryPending).toBe(false);
  });
});

