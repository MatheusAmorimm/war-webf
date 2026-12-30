import {
  MAX_AVATAR_DATA_URL_LENGTH,
  isAvatarPresetId,
  isValidAvatarDataUrl,
  type AvatarPresetId,
} from '@/application/account/avatars';
import { getLocale } from '@/presentation/i18n/locale';
import { el } from './dom';

export { isAvatarPresetId, isValidAvatarDataUrl, type AvatarPresetId };

export interface AvatarPresetDef {
  readonly id: AvatarPresetId;
  readonly labelPt: string;
  readonly labelEn: string;
  readonly bg: string;
  readonly accent: string;
  readonly icon: string;
}

export const AVATAR_PRESETS: readonly AvatarPresetDef[] = Object.freeze([
  { id: 'marshal', labelPt: 'Marechal', labelEn: 'Marshal', bg: '#1d2b3a', accent: '#edd26f', icon: '★' },
  { id: 'admiral', labelPt: 'Almirante', labelEn: 'Admiral', bg: '#0c2c44', accent: '#38bdf8', icon: '⚓' },
  { id: 'aviator', labelPt: 'Aviador', labelEn: 'Aviator', bg: '#1a2f2e', accent: '#34d399', icon: '✈' },
  { id: 'strategist', labelPt: 'Estrategista', labelEn: 'Strategist', bg: '#261e38', accent: '#c084fc', icon: '♟' },
  { id: 'empress', labelPt: 'Imperatriz', labelEn: 'Empress', bg: '#351c27', accent: '#fb7185', icon: '♛' },
  { id: 'vanguard', labelPt: 'Vanguarda', labelEn: 'Vanguard', bg: '#381e12', accent: '#fb923c', icon: '⚔' },
  { id: 'sentinel', labelPt: 'Sentinela', labelEn: 'Sentinel', bg: '#1a2632', accent: '#94a3b8', icon: '🛡' },
  { id: 'diplomat', labelPt: 'Diplomata', labelEn: 'Diplomat', bg: '#1d2f1a', accent: '#a3e635', icon: '✦' },
]);

export const AVATAR_PRESET_MAP: Readonly<Record<AvatarPresetId, AvatarPresetDef>> = Object.freeze(
  AVATAR_PRESETS.reduce(
    (acc, item) => {
      acc[item.id] = item;
      return acc;
    },
    {} as Record<AvatarPresetId, AvatarPresetDef>
  )
);

const MAX_RAW_PHOTO_BYTES = 3 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

export function getAvatarLabel(preset: AvatarPresetId): string {
  const def = AVATAR_PRESET_MAP[preset] ?? AVATAR_PRESET_MAP.marshal;
  return getLocale() === 'en-US' ? def.labelEn : def.labelPt;
}

function hasValidImageMagicBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return true;
  // PNG: 89 50 4E 47
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return true;
  // WebP: RIFF....WEBP
  const isRiff = bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46;
  const isWebp = bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50;
  return isRiff && isWebp;
}

// Validates MIME + magic bytes, strips EXIF/GPS by redrawing onto a 160x160 canvas, and encodes compact JPEG.
export async function processAvatarPhotoFile(
  file: File
): Promise<{ readonly ok: true; readonly dataUrl: string } | { readonly ok: false; readonly error: string }> {
  const isEn = getLocale() === 'en-US';
  if (!ALLOWED_MIME_TYPES.has(file.type)) {
    return {
      ok: false,
      error: isEn
        ? 'Invalid image format. Use JPEG, PNG, or WebP.'
        : 'Formato inválido. Use uma imagem JPEG, PNG ou WebP.',
    };
  }
  if (file.size > MAX_RAW_PHOTO_BYTES) {
    return {
      ok: false,
      error: isEn ? 'Image is too large (max 3 MB).' : 'A imagem é muito grande (máximo 3 MB).',
    };
  }

  let buf: ArrayBuffer;
  try {
    buf = await file.arrayBuffer();
  } catch {
    return {
      ok: false,
      error: isEn ? 'Could not read image file.' : 'Não foi possível ler a imagem.',
    };
  }
  if (!hasValidImageMagicBytes(new Uint8Array(buf.slice(0, 16)))) {
    return {
      ok: false,
      error: isEn ? 'Invalid or corrupted image file.' : 'Arquivo de imagem inválido ou corrompido.',
    };
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const elImg = new Image();
      elImg.onload = () => resolve(elImg);
      elImg.onerror = () => reject(new Error('Image load failed'));
      elImg.src = objectUrl;
    });

    const size = 160;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return {
        ok: false,
        error: isEn ? 'Could not process image.' : 'Não foi possível processar a imagem.',
      };
    }

    // Center-crop square to keep aspect ratio clean without stretching.
    const minSide = Math.min(img.naturalWidth || img.width, img.naturalHeight || img.height);
    const sx = ((img.naturalWidth || img.width) - minSide) / 2;
    const sy = ((img.naturalHeight || img.height) - minSide) / 2;
    ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);

    let quality = 0.78;
    let dataUrl = canvas.toDataURL('image/jpeg', quality);
    while (dataUrl.length > MAX_AVATAR_DATA_URL_LENGTH && quality > 0.35) {
      quality -= 0.1;
      dataUrl = canvas.toDataURL('image/jpeg', quality);
    }

    if (!isValidAvatarDataUrl(dataUrl)) {
      return {
        ok: false,
        error: isEn
          ? 'Could not compress image to the allowed limit.'
          : 'Não foi possível compactar a foto para o limite permitido.',
      };
    }
    return { ok: true, dataUrl };
  } catch {
    return {
      ok: false,
      error: isEn ? 'Corrupted or unsupported image.' : 'Imagem corrompida ou não suportada.',
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function createAvatarElement(
  preset: AvatarPresetId,
  photoUrl: string | null | undefined,
  sizeClass = 'w-9 h-9'
): HTMLElement {
  if (isValidAvatarDataUrl(photoUrl)) {
    const img = el('img', {
      className: `${sizeClass} rounded-full object-cover border border-[#edd26f]/70 shadow shrink-0`,
      attrs: { src: photoUrl ?? '', alt: getAvatarLabel(preset), referrerpolicy: 'no-referrer' },
    });
    return img;
  }

  const def = AVATAR_PRESET_MAP[preset] ?? AVATAR_PRESET_MAP.marshal;
  const wrap = el(
    'div',
    {
      className: `${sizeClass} rounded-full flex items-center justify-center border font-black shadow shrink-0 select-none`,
      style: {
        backgroundColor: def.bg,
        borderColor: def.accent,
        color: def.accent,
      },
      title: getAvatarLabel(def.id),
    },
    el('span', { className: 'text-[1.05em] leading-none', text: def.icon })
  );
  return wrap;
}

