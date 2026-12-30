import type { StoragePort } from '@/application/ports/storage-port';

export class BrowserStorage implements StoragePort {
  getItem(key: string): string | null {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  setItem(key: string, value: string): void {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // Ignore quota / private browsing errors gracefully.
    }
  }

  removeItem(key: string): void {
    try {
      window.localStorage.removeItem(key);
    } catch {
      // Ignore private browsing errors gracefully.
    }
  }
}

export class SessionBrowserStorage implements StoragePort {
  getItem(key: string): string | null {
    try {
      return window.sessionStorage.getItem(key);
    } catch {
      return null;
    }
  }

  setItem(key: string, value: string): void {
    try {
      window.sessionStorage.setItem(key, value);
    } catch {
      // Ignore quota / private browsing errors gracefully.
    }
  }

  removeItem(key: string): void {
    try {
      window.sessionStorage.removeItem(key);
    } catch {
      // Ignore private browsing errors gracefully.
    }
  }
}

// Removes legacy sensitive game/session keys from persistent localStorage on startup.
export function purgeLegacySensitiveLocalStorage(): void {
  if (typeof window === 'undefined') return;
  try {
    const store = window.localStorage;
    const toRemove: string[] = [];
    for (let i = 0; i < store.length; i += 1) {
      const key = store.key(i);
      if (
        key &&
        (key.startsWith('war:autosave:') ||
          key.startsWith('war:token:') ||
          key === 'war:last-host-room' ||
          key === 'war:last-joined-room')
      ) {
        toRemove.push(key);
      }
    }
    for (const key of toRemove) {
      store.removeItem(key);
    }
  } catch {
    // Ignore storage errors in restricted browsing modes.
  }
}

