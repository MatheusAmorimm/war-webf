import type { ClockPort, TimerHandle } from '@/application/ports/clock-port';

export class SystemClock implements ClockPort {
  now(): number {
    return Date.now();
  }

  setTimeout(callback: () => void, delayMs: number): TimerHandle {
    return globalThis.setTimeout(callback, delayMs);
  }

  clearTimeout(handle: TimerHandle): void {
    globalThis.clearTimeout(handle);
  }
}

interface ScheduledTask {
  readonly id: number;
  readonly runAt: number;
  readonly callback: () => void;
}

// Deterministic fake clock for fast, reliable session/bot tests.
export class FakeClock implements ClockPort {
  private currentTime: number;
  private nextId = 1;
  private tasks: ScheduledTask[] = [];

  constructor(initialTime = 0) {
    this.currentTime = initialTime;
  }

  now(): number {
    return this.currentTime;
  }

  setTimeout(callback: () => void, delayMs: number): TimerHandle {
    const id = this.nextId++;
    this.tasks.push({ id, runAt: this.currentTime + delayMs, callback });
    this.tasks.sort((a, b) => a.runAt - b.runAt);
    return id as unknown as TimerHandle;
  }

  clearTimeout(handle: TimerHandle): void {
    const id = handle as unknown as number;
    this.tasks = this.tasks.filter((t) => t.id !== id);
  }

  advanceBy(ms: number): void {
    const target = this.currentTime + ms;
    while (true) {
      const next = this.tasks[0];
      if (!next || next.runAt > target) break;
      this.tasks.shift();
      this.currentTime = next.runAt;
      next.callback();
    }
    this.currentTime = target;
  }
}

