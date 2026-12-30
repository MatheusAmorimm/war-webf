export type AvatarPresetId =
  | 'marshal'
  | 'admiral'
  | 'aviator'
  | 'strategist'
  | 'empress'
  | 'vanguard'
  | 'sentinel'
  | 'diplomat';

export const AVATAR_PRESET_IDS: readonly AvatarPresetId[] = Object.freeze([
  'marshal',
  'admiral',
  'aviator',
  'strategist',
  'empress',
  'vanguard',
  'sentinel',
  'diplomat',
]);

const AVATAR_PRESET_SET: ReadonlySet<string> = new Set(AVATAR_PRESET_IDS);

export const MAX_AVATAR_DATA_URL_LENGTH = 45_000;
const VALID_DATA_URL_REGEX = /^data:image\/(jpeg|webp|png);base64,[A-Za-z0-9+/=]+$/;

export function isAvatarPresetId(value: unknown): value is AvatarPresetId {
  return typeof value === 'string' && AVATAR_PRESET_SET.has(value);
}

export function isValidAvatarDataUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  return url.length <= MAX_AVATAR_DATA_URL_LENGTH && VALID_DATA_URL_REGEX.test(url);
}

