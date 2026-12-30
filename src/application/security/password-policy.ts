export interface PasswordValidationResult {
  readonly valid: boolean;
  readonly minLength: boolean;
  readonly hasUpper: boolean;
  readonly hasLower: boolean;
  readonly hasSpecial: boolean;
}

export const MIN_PASSWORD_LENGTH = 8;

// Enforces strong account password policy: 8+ chars, uppercase, lowercase, and at least one of # @ !.
export function validatePassword(password: string): PasswordValidationResult {
  const minLength = password.length >= MIN_PASSWORD_LENGTH;
  const hasUpper = /[A-Z]/.test(password);
  const hasLower = /[a-z]/.test(password);
  const hasSpecial = /[#@!]/.test(password);
  return {
    valid: minLength && hasUpper && hasLower && hasSpecial,
    minLength,
    hasUpper,
    hasLower,
    hasSpecial,
  };
}

