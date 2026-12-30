export interface PasswordValidationResult {
  readonly valid: boolean;
  readonly minLength: boolean;
  readonly hasUpper: boolean;
  readonly hasLower: boolean;
  readonly hasDigit: boolean;
  readonly hasSpecial: boolean;
}

export const MIN_PASSWORD_LENGTH = 8;

// Matches Supabase Auth / GoTrue ASCII symbol set (32 printable punctuation characters).
const PASSWORD_SYMBOL_REGEX = /[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~]/;

// Enforces Supabase Auth "Lowercase, uppercase, digits and symbols" policy (min 8 chars).
export function validatePassword(password: string): PasswordValidationResult {
  const minLength = password.length >= MIN_PASSWORD_LENGTH;
  const hasUpper = /[A-Z]/.test(password);
  const hasLower = /[a-z]/.test(password);
  const hasDigit = /[0-9]/.test(password);
  const hasSpecial = PASSWORD_SYMBOL_REGEX.test(password);
  return {
    valid: minLength && hasUpper && hasLower && hasDigit && hasSpecial,
    minLength,
    hasUpper,
    hasLower,
    hasDigit,
    hasSpecial,
  };
}

