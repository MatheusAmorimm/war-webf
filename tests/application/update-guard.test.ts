import { describe, expect, it, vi } from 'vitest';
import {
  BrowserUpdateGuard,
  type UpdateGuardWindowLike,
} from '@/infrastructure/net/update-guard';

interface FakeEvent {
  defaultPrevented: boolean;
  returnValue?: string;
  preventDefault(): void;
}

function createFakeWindow() {
  const listeners = new Map<string, Set<EventListener>>();
  const docListeners = new Map<string, Set<EventListener>>();
  const intervals = new Map<number, () => void>();
  let nextId = 1;
  let visibilityState = 'visible';

  const win: UpdateGuardWindowLike = {
    addEventListener(type, listener) {
      const set = listeners.get(type) ?? new Set<EventListener>();
      set.add(listener as EventListener);
      listeners.set(type, set);
    },
    removeEventListener(type, listener) {
      listeners.get(type)?.delete(listener as EventListener);
    },
    setInterval(handler) {
      const id = nextId++;
      intervals.set(id, handler);
      return id;
    },
    clearInterval(id) {
      intervals.delete(id);
    },
    document: {
      get visibilityState() {
        return visibilityState;
      },
      addEventListener(type, listener) {
        const set = docListeners.get(type) ?? new Set<EventListener>();
        set.add(listener as EventListener);
        docListeners.set(type, set);
      },
      removeEventListener(type, listener) {
        docListeners.get(type)?.delete(listener as EventListener);
      },
    },
  };

  const dispatch = (type: string): FakeEvent => {
    const ev: FakeEvent = {
      defaultPrevented: false,
      preventDefault() {
        this.defaultPrevented = true;
      },
    };
    for (const fn of listeners.get(type) ?? []) {
      fn(ev as unknown as Event);
    }
    return ev;
  };

  const dispatchVisibility = (state: 'visible' | 'hidden') => {
    visibilityState = state;
    for (const fn of docListeners.get('visibilitychange') ?? []) {
      fn({} as Event);
    }
  };

  const runIntervals = () => {
    for (const fn of intervals.values()) fn();
  };

  return { win, dispatch, dispatchVisibility, runIntervals, intervals };
}

describe('BrowserUpdateGuard', () => {
  it('blocks beforeunload while locked and allows unload when unlocked', () => {
    const fake = createFakeWindow();
    let locked = true;
    const guard = new BrowserUpdateGuard({
      buildId: 'v1',
      win: fake.win,
      reload: vi.fn(),
    });
    guard.start({
      isLocked: () => locked,
      onUpdateDeferred: vi.fn(),
      onUpdateReady: vi.fn(),
    });

    const blocked = fake.dispatch('beforeunload');
    expect(blocked.defaultPrevented).toBe(true);
    expect(blocked.returnValue).toBe('');

    locked = false;
    const allowed = fake.dispatch('beforeunload');
    expect(allowed.defaultPrevented).toBe(false);

    guard.dispose();
  });

  it('intercepts vite:preloadError, defers while locked, and unlocks on match end', () => {
    const fake = createFakeWindow();
    let locked = true;
    const reload = vi.fn();
    const onUpdateDeferred = vi.fn();
    const onUpdateReady = vi.fn();
    const guard = new BrowserUpdateGuard({
      buildId: 'v1',
      win: fake.win,
      reload,
    });
    guard.start({
      isLocked: () => locked,
      onUpdateDeferred,
      onUpdateReady,
    });

    const ev = fake.dispatch('vite:preloadError');
    expect(ev.defaultPrevented).toBe(true);
    expect(guard.hasPendingUpdate()).toBe(true);
    expect(onUpdateDeferred).toHaveBeenCalledTimes(1);
    expect(onUpdateReady).not.toHaveBeenCalled();

    // Hard lock refuses reload while match is still active.
    expect(guard.applyUpdateNow()).toBe(false);
    expect(reload).not.toHaveBeenCalled();

    // Once the match ends, notifyLockStateChanged surfaces update ready and permits reload.
    locked = false;
    guard.notifyLockStateChanged();
    expect(onUpdateReady).toHaveBeenCalledTimes(1);
    expect(guard.applyUpdateNow()).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);

    // After applying update, beforeunload lock is removed so browser reloads silently.
    const afterApply = fake.dispatch('beforeunload');
    expect(afterApply.defaultPrevented).toBe(false);
    guard.dispose();
  });

  it('detects a newer remote buildId via /version.json and defers until unlocked', async () => {
    const fake = createFakeWindow();
    let locked = true;
    let currentTime = 1_000;
    const reload = vi.fn();
    const onUpdateDeferred = vi.fn();
    const onUpdateReady = vi.fn();
    const fetchVersion = vi.fn<() => Promise<string | null>>().mockResolvedValue('v2');

    const guard = new BrowserUpdateGuard({
      buildId: 'v1',
      win: fake.win,
      fetchVersion,
      reload,
      now: () => currentTime,
      minCheckIntervalMs: 10_000,
    });
    guard.start({
      isLocked: () => locked,
      onUpdateDeferred,
      onUpdateReady,
    });

    await guard.checkForUpdate();
    expect(fetchVersion).toHaveBeenCalledTimes(1);
    expect(onUpdateDeferred).toHaveBeenCalledTimes(1);
    expect(onUpdateReady).not.toHaveBeenCalled();
    expect(guard.applyUpdateNow()).toBe(false);

    // Subsequent checks do not re-notify while update is already pending.
    currentTime += 60_000;
    await guard.checkForUpdate();
    expect(fetchVersion).toHaveBeenCalledTimes(1);

    locked = false;
    guard.notifyLockStateChanged();
    expect(onUpdateReady).toHaveBeenCalledTimes(1);
    expect(guard.applyUpdateNow()).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
    guard.dispose();
  });

  it('skips remote polling in dev mode', async () => {
    const fake = createFakeWindow();
    const fetchVersion = vi.fn<() => Promise<string | null>>().mockResolvedValue('v2');
    const guard = new BrowserUpdateGuard({
      buildId: 'dev',
      win: fake.win,
      fetchVersion,
    });
    guard.start({
      isLocked: () => false,
      onUpdateDeferred: vi.fn(),
      onUpdateReady: vi.fn(),
    });

    expect(fake.intervals.size).toBe(0);
    await guard.checkForUpdate();
    expect(fetchVersion).not.toHaveBeenCalled();
    guard.dispose();
  });
});

