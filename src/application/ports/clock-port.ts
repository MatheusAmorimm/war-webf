export type TimerHandle = ReturnType<typeof setTimeout>;

export interface ClockPort {
  now(): number;
  setTimeout(callback: () => void, delayMs: number): TimerHandle;
  clearTimeout(handle: TimerHandle): void;
}

