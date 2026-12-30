export type AppLocale = 'pt-BR' | 'en-US';

const LOCALE_STORAGE_KEY = 'fg:pref:locale';

type LocaleListener = (locale: AppLocale) => void;

const listeners = new Set<LocaleListener>();
let currentLocale: AppLocale = readInitialLocale();

function readInitialLocale(): AppLocale {
  if (typeof window === 'undefined') return 'pt-BR';
  try {
    const stored = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    if (stored === 'en-US' || stored === 'pt-BR') return stored;
  } catch {
    // Ignore storage access errors in private mode.
  }
  return 'pt-BR';
}

export function getLocale(): AppLocale {
  return currentLocale;
}

export function setLocale(locale: AppLocale): void {
  if (locale === currentLocale) return;
  currentLocale = locale;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, locale);
    } catch {
      // Ignore storage access errors.
    }
  }
  if (typeof document !== 'undefined') {
    document.documentElement.lang = locale;
    document.title =
      locale === 'en-US'
        ? 'Global Frontier — Online 3D Strategy'
        : 'Fronteira Global — Estratégia Online 3D';
  }
  for (const listener of listeners) {
    listener(currentLocale);
  }
}

export function toggleLocale(): AppLocale {
  const next: AppLocale = currentLocale === 'pt-BR' ? 'en-US' : 'pt-BR';
  setLocale(next);
  return next;
}

export function subscribeLocale(listener: LocaleListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

