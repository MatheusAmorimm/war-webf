import type { PwaInstallOutcome, PwaInstallState, PwaPort } from '@/application/ports/pwa-port';

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

interface NavigatorWithStandalone extends Navigator {
  readonly standalone?: boolean;
}

interface ScreenOrientationWithLock extends ScreenOrientation {
  lock?(orientation: string): Promise<void>;
}

function detectInstalled(): boolean {
  if (typeof window === 'undefined') return false;
  const standaloneQuery = window.matchMedia?.('(display-mode: standalone)').matches ?? false;
  const fullscreenQuery = window.matchMedia?.('(display-mode: fullscreen)').matches ?? false;
  const iosStandalone = Boolean((navigator as NavigatorWithStandalone).standalone);
  return standaloneQuery || fullscreenQuery || iosStandalone;
}

function detectIos(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  if (/iphone|ipad|ipod/i.test(ua)) return true;
  // iPadOS 13+ reports MacIntel with touch points.
  return navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
}

function detectMobile(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const mobileUa = /android|iphone|ipad|ipod|mobile/i.test(navigator.userAgent);
  return coarse || mobileUa;
}

// Handles Service Worker registration, beforeinstallprompt capture, install state, and landscape lock.
export class BrowserPwaInstallAdapter implements PwaPort {
  private state: PwaInstallState;
  private deferredPrompt: BeforeInstallPromptEvent | null = null;
  private readonly listeners = new Set<(state: PwaInstallState) => void>();

  constructor() {
    this.state = {
      installed: detectInstalled(),
      canNativePrompt: false,
      isIos: detectIos(),
      isMobile: detectMobile(),
    };

    if (typeof window !== 'undefined') {
      this.bindEvents();
      this.registerServiceWorker();
    }
  }

  getState(): PwaInstallState {
    return this.state;
  }

  subscribe(listener: (state: PwaInstallState) => void): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async promptInstall(): Promise<PwaInstallOutcome> {
    if (this.deferredPrompt) {
      const promptEvent = this.deferredPrompt;
      this.deferredPrompt = null;
      this.updateState({ canNativePrompt: false });
      try {
        await promptEvent.prompt();
        const choice = await promptEvent.userChoice;
        if (choice.outcome === 'accepted') {
          return 'accepted';
        }
        return 'dismissed';
      } catch {
        return this.state.isIos ? 'ios-guide' : 'manual-guide';
      }
    }
    return this.state.isIos ? 'ios-guide' : 'manual-guide';
  }

  async requestLandscapeLock(): Promise<void> {
    if (typeof screen === 'undefined') return;
    const orientation = screen.orientation as ScreenOrientationWithLock | undefined;
    if (!orientation?.lock) return;
    try {
      await orientation.lock('landscape');
    } catch {
      // Browsers may reject orientation lock outside fullscreen or on unsupported devices.
    }
  }

  private updateState(patch: Partial<PwaInstallState>): void {
    this.state = { ...this.state, ...patch };
    for (const listener of this.listeners) {
      listener(this.state);
    }
  }

  private bindEvents(): void {
    window.addEventListener('beforeinstallprompt', (event) => {
      event.preventDefault();
      this.deferredPrompt = event as BeforeInstallPromptEvent;
      this.updateState({ canNativePrompt: true });
    });

    window.addEventListener('appinstalled', () => {
      this.deferredPrompt = null;
      this.updateState({ installed: true, canNativePrompt: false });
    });

    const displayQuery = window.matchMedia?.('(display-mode: standalone)');
    displayQuery?.addEventListener?.('change', () => {
      this.updateState({ installed: detectInstalled() });
    });
  }

  private registerServiceWorker(): void {
    if (!('serviceWorker' in navigator)) return;
    const isSecure =
      window.location.protocol === 'https:' ||
      window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1';
    if (!isSecure) return;

    const register = () => {
      void navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => undefined);
    };
    if (document.readyState === 'complete') {
      register();
    } else {
      window.addEventListener('load', register, { once: true });
    }
  }
}

