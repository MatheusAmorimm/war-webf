import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseAuthCallbackFromUrl } from '@/application/security/auth-recovery';
import { MemoryStorage } from '@/infrastructure/storage/memory-storage';

const mockCreateClient = vi.fn();

vi.mock('@supabase/supabase-js', () => ({
  createClient: (...args: unknown[]) => mockCreateClient(...args),
}));

import { SupabaseAccountAdapter } from '@/infrastructure/account/supabase-account-adapter';

afterEach(() => {
  mockCreateClient.mockReset();
  vi.unstubAllGlobals();
});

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

describe('SupabaseAccountAdapter password recovery regression tests', () => {
  function setupMockClient(options?: { dropSessionBeforeUpdate?: boolean }) {
    let activeSession: { access_token: string; refresh_token: string } | null = null;
    let authCallback: ((event: string, session: unknown) => void) | null = null;
    let dropOnce = Boolean(options?.dropSessionBeforeUpdate);

    const user = { id: 'user-1', email: 'player@example.com' };

    const client = {
      rpc: vi.fn().mockResolvedValue({ data: null, error: null }),
      auth: {
        onAuthStateChange: vi.fn((cb: (event: string, session: unknown) => void) => {
          authCallback = cb;
          return { data: { subscription: { unsubscribe: vi.fn() } } };
        }),
        setSession: vi.fn(async (tokens: { access_token: string; refresh_token: string }) => {
          activeSession = { ...tokens };
          return { data: { user, session: activeSession }, error: null };
        }),
        verifyOtp: vi.fn(async () => {
          activeSession = { access_token: 'otp-acc', refresh_token: 'otp-ref' };
          return { data: { user, session: activeSession }, error: null };
        }),
        getSession: vi.fn(async () => {
          if (dropOnce) {
            dropOnce = false;
            return { data: { session: null }, error: null };
          }
          return { data: { session: activeSession }, error: null };
        }),
        updateUser: vi.fn(async () => {
          if (!activeSession) {
            return { data: { user: null }, error: { message: 'Auth session missing!' } };
          }
          return { data: { user }, error: null };
        }),
        signOut: vi.fn(async () => {
          activeSession = null;
          return { error: null };
        }),
      },
    };

    mockCreateClient.mockReturnValue(client);
    vi.stubGlobal('__SUPABASE_URL__', 'https://example.supabase.co');
    vi.stubGlobal('__SUPABASE_PUBLISHABLE_KEY__', 'sb_publishable_test_key');

    return {
      client,
      emitInitialNullSession: () => authCallback?.('INITIAL_SESSION', null),
      clearActiveSessionForTest: () => {
        activeSession = null;
      },
    };
  }

  it('creates a single client across concurrent init/reportPresence/beginPasswordRecovery and survives INITIAL_SESSION null', async () => {
    const mock = setupMockClient();
    const adapter = new SupabaseAccountAdapter(new MemoryStorage());

    const initP = adapter.init();
    adapter.reportPresence({ status: 'auth' });
    const beginP = adapter.beginPasswordRecovery({
      kind: 'session_tokens',
      accessToken: 'acc-rec-1',
      refreshToken: 'ref-rec-1',
    });

    const [, beginRes] = await Promise.all([initP, beginP]);
    expect(beginRes.ok).toBe(true);
    expect(mockCreateClient).toHaveBeenCalledTimes(1);
    expect(adapter.getState().passwordRecoveryPending).toBe(true);

    // Delayed INITIAL_SESSION(null) must not clobber the active recovery authUser.
    mock.emitInitialNullSession();

    const completeRes = await adapter.completePasswordRecovery({
      newPassword: 'NewStrong@Password1',
    });
    expect(completeRes.ok).toBe(true);
    expect(mock.client.auth.updateUser).toHaveBeenCalledWith({
      password: 'NewStrong@Password1',
    });
    expect(mock.client.auth.signOut).toHaveBeenCalledTimes(1);
    expect(adapter.getState().passwordRecoveryPending).toBe(false);
  });

  it('re-hydrates recovery session via setSession when getSession returns null before updateUser', async () => {
    const mock = setupMockClient();
    const adapter = new SupabaseAccountAdapter(new MemoryStorage());
    await adapter.init();

    const beginRes = await adapter.beginPasswordRecovery({
      kind: 'token_hash',
      tokenHash: 'recovery-hash-1',
    });
    expect(beginRes.ok).toBe(true);

    // Simulate memory session disappearing before completePasswordRecovery runs.
    mock.clearActiveSessionForTest();
    mock.client.auth.setSession.mockClear();

    const completeRes = await adapter.completePasswordRecovery({
      newPassword: 'Recovered@Password9',
    });
    expect(completeRes.ok).toBe(true);
    expect(mock.client.auth.setSession).toHaveBeenCalledWith({
      access_token: 'otp-acc',
      refresh_token: 'otp-ref',
    });
    expect(mock.client.auth.updateUser).toHaveBeenCalledWith({
      password: 'Recovered@Password9',
    });
  });

  it('translates raw Auth session missing errors cleanly', async () => {
    const mock = setupMockClient();
    const adapter = new SupabaseAccountAdapter(new MemoryStorage());
    await adapter.init();

    const beginRes = await adapter.beginPasswordRecovery({
      kind: 'session_tokens',
      accessToken: 'acc-1',
      refreshToken: 'ref-1',
    });
    expect(beginRes.ok).toBe(true);

    mock.client.auth.updateUser.mockResolvedValueOnce({
      data: { user: null },
      error: { message: 'Auth session missing!' },
    });

    const completeRes = await adapter.completePasswordRecovery({
      newPassword: 'NewStrong@Password1',
    });
    expect(completeRes.ok).toBe(false);
    expect(completeRes.error).toBe(
      'Sessão de recuperação expirada ou ausente. Solicite um novo link por e-mail.'
    );
  });
});
