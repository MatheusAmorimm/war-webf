import type { UpdateGuardHandlers, UpdateGuardPort } from '@/application/ports/update-guard-port';
import { fetchWithTimeout } from './http-client';

export interface UpdateGuardWindowLike {
  addEventListener(type: string, listener: EventListenerOrEventListenerObject): void;
  removeEventListener(type: string, listener: EventListenerOrEventListenerObject): void;
  setInterval(handler: () => void, timeout: number): number;
  clearInterval(id: number): void;
  readonly document?: {
    readonly visibilityState: string;
    addEventListener(type: string, listener: EventListenerOrEventListenerObject): void;
    removeEventListener(type: string, listener: EventListenerOrEventListenerObject): void;
  };
}

export interface BrowserUpdateGuardOptions {
  readonly buildId?: string;
  readonly pollIntervalMs?: number;
  readonly minCheckIntervalMs?: number;
  readonly fetchVersion?: () => Promise<string | null>;
  readonly reload?: () => void;
  readonly win?: UpdateGuardWindowLike;
  readonly now?: () => number;
}

const DEFAULT_POLL_INTERVAL_MS = 180_000;
const DEFAULT_MIN_CHECK_INTERVAL_MS = 30_000;

async function fetchRemoteBuildId(): Promise<string | null> {
  try {
    const res = await fetchWithTimeout('/version.json', { cache: 'no-store' }, 4_000);
    if (!res.ok) return null;
    const data = (await res.json()) as { buildId?: unknown };
    return typeof data.buildId === 'string' && data.buildId.trim() ? data.buildId.trim() : null;
  } catch {
    return null;
  }
}

// Prevents live deploys (Vite preload errors / new build IDs) and accidental browser refreshes
// from knocking down an active match. Defers updates until the match ends or the user exits.
export class BrowserUpdateGuard implements UpdateGuardPort {
  private readonly buildId: string;
  private readonly pollIntervalMs: number;
  private readonly minCheckIntervalMs: number;
  private readonly fetchVersion: () => Promise<string | null>;
  private readonly reload: () => void;
  private readonly win: UpdateGuardWindowLike | null;
  private readonly now: () => number;

  private handlers: UpdateGuardHandlers | null = null;
  private pendingUpdate = false;
  private deferredNotified = false;
  private readyNotified = false;
  private lastCheckAt = 0;
  private pollTimer: number | null = null;
  private started = false;

  private readonly onBeforeUnload = (event: Event) => {
    if (!this.handlers?.isLocked()) return;
    event.preventDefault();
    // Standard browser confirmation prompt while a match or online room is active.
    (event as BeforeUnloadEvent).returnValue = '';
  };

  private readonly onPreloadError = (event: Event) => {
    // Always intercept Vite's default full-page reload when a chunk hash changes after a deploy.
    event.preventDefault();
    this.markUpdateDetected();
  };

  private readonly onVisibilityChange = () => {
    if (this.win?.document?.visibilityState === 'visible') {
      void this.checkForUpdate();
    }
  };

  constructor(options: BrowserUpdateGuardOptions = {}) {
    const injectedBuildId = typeof __APP_BUILD_ID__ === 'string' ? __APP_BUILD_ID__ : 'dev';
    this.buildId = options.buildId ?? injectedBuildId;
    this.pollIntervalMs = options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
    this.minCheckIntervalMs = options.minCheckIntervalMs ?? DEFAULT_MIN_CHECK_INTERVAL_MS;
    this.fetchVersion = options.fetchVersion ?? fetchRemoteBuildId;
    this.reload =
      options.reload ??
      (() => {
        if (typeof window !== 'undefined') window.location.reload();
      });
    this.win =
      options.win ??
      (typeof window !== 'undefined' ? (window as unknown as UpdateGuardWindowLike) : null);
    this.now = options.now ?? (() => Date.now());
  }

  start(handlers: UpdateGuardHandlers): void {
    this.dispose();
    this.handlers = handlers;
    this.started = true;
    if (!this.win) return;

    this.win.addEventListener('beforeunload', this.onBeforeUnload);
    this.win.addEventListener('vite:preloadError', this.onPreloadError);

    if (this.buildId !== 'dev') {
      this.win.document?.addEventListener('visibilitychange', this.onVisibilityChange);
      this.pollTimer = this.win.setInterval(() => {
        void this.checkForUpdate();
      }, this.pollIntervalMs);
    }
  }

  async checkForUpdate(): Promise<void> {
    if (!this.started || this.buildId === 'dev' || this.pendingUpdate) return;
    const currentNow = this.now();
    if (this.lastCheckAt > 0 && currentNow - this.lastCheckAt < this.minCheckIntervalMs) {
      return;
    }
    this.lastCheckAt = currentNow;
    const remoteBuildId = await this.fetchVersion();
    if (remoteBuildId && remoteBuildId !== this.buildId) {
      this.markUpdateDetected();
    }
  }

  notifyLockStateChanged(): void {
    if (!this.handlers || !this.pendingUpdate) return;
    if (!this.handlers.isLocked() && !this.readyNotified) {
      this.readyNotified = true;
      this.handlers.onUpdateReady();
    }
  }

  hasPendingUpdate(): boolean {
    return this.pendingUpdate;
  }

  applyUpdateNow(): boolean {
    if (!this.handlers || this.handlers.isLocked()) {
      return false;
    }
    this.win?.removeEventListener('beforeunload', this.onBeforeUnload);
    this.reload();
    return true;
  }

  dispose(): void {
    if (this.win) {
      this.win.removeEventListener('beforeunload', this.onBeforeUnload);
      this.win.removeEventListener('vite:preloadError', this.onPreloadError);
      this.win.document?.removeEventListener('visibilitychange', this.onVisibilityChange);
      if (this.pollTimer !== null) {
        this.win.clearInterval(this.pollTimer);
        this.pollTimer = null;
      }
    }
    this.started = false;
    this.handlers = null;
  }

  private markUpdateDetected(): void {
    this.pendingUpdate = true;
    if (!this.handlers) return;

    if (this.handlers.isLocked()) {
      if (!this.deferredNotified) {
        this.deferredNotified = true;
        this.handlers.onUpdateDeferred();
      }
      return;
    }

    if (!this.readyNotified) {
      this.readyNotified = true;
      this.handlers.onUpdateReady();
    }
  }
}

