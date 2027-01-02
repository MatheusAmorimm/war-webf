export type PasswordRecoveryToken =
  | { readonly kind: 'session_tokens'; readonly accessToken: string; readonly refreshToken: string }
  | { readonly kind: 'token_hash'; readonly tokenHash: string };

export type AuthRecoveryErrorCode = 'expired_or_invalid';

export interface AuthCallbackParseResult {
  readonly roomCode: string | null;
  readonly confirmedEmail: boolean;
  readonly recoveryToken: PasswordRecoveryToken | null;
  readonly recoveryErrorCode: AuthRecoveryErrorCode | null;
}

export function parseAuthCallbackFromUrl(search: string, hash: string): AuthCallbackParseResult {
  const searchParams = new URLSearchParams(search);
  const hashParams = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);

  const rawRoom = searchParams.get('room')?.trim().toUpperCase().replace(/[^A-Z0-9]/g, '') ?? '';
  const roomCode = rawRoom.length === 6 ? rawRoom : null;

  const searchType = searchParams.get('type')?.toLowerCase() ?? '';
  const hashType = hashParams.get('type')?.toLowerCase() ?? '';
  const confirmedEmail = hashType === 'signup' || searchType === 'signup';

  let recoveryToken: PasswordRecoveryToken | null = null;
  const accessToken = hashParams.get('access_token')?.trim() ?? '';
  const refreshToken = hashParams.get('refresh_token')?.trim() ?? '';
  const tokenHash = (searchParams.get('token_hash') ?? hashParams.get('token_hash') ?? '').trim();

  if (hashType === 'recovery' && accessToken && refreshToken) {
    recoveryToken = { kind: 'session_tokens', accessToken, refreshToken };
  } else if ((searchType === 'recovery' || hashType === 'recovery') && tokenHash) {
    recoveryToken = { kind: 'token_hash', tokenHash };
  }

  let recoveryErrorCode: AuthRecoveryErrorCode | null = null;
  if (recoveryToken === null && !confirmedEmail) {
    const hasError = Boolean(
      hashParams.get('error') ||
        searchParams.get('error') ||
        hashParams.get('error_code') ||
        searchParams.get('error_code')
    );
    if (hasError) {
      recoveryErrorCode = 'expired_or_invalid';
    }
  }

  return {
    roomCode,
    confirmedEmail,
    recoveryToken,
    recoveryErrorCode,
  };
}

