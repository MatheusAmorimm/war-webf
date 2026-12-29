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

