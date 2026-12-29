import type { RngPort } from '@/domain/ports';

// Deterministic PRNG (Mulberry32) for reproducible tests and replays.
export class SeededRng implements RngPort {
  private state: number;

  constructor(seed: number) {
    this.state = seed >>> 0;
  }

  private nextUint32(): number {
    this.state = (this.state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(this.state ^ (this.state >>> 15), 1 | this.state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return (t ^ (t >>> 14)) >>> 0;
  }

  nextInt(minInclusive: number, maxInclusive: number): number {
    if (
      !Number.isSafeInteger(minInclusive) ||
      !Number.isSafeInteger(maxInclusive) ||
      maxInclusive < minInclusive
    ) {
      throw new RangeError(`Invalid range [${minInclusive}, ${maxInclusive}]`);
    }
    const span = maxInclusive - minInclusive + 1;
    // Rejection sampling avoids modulo bias.
    const limit = Math.floor(0x1_0000_0000 / span) * span;
    let value = this.nextUint32();
    while (value >= limit) {
      value = this.nextUint32();
    }
    return minInclusive + (value % span);
  }

  shuffle<T>(items: readonly T[]): T[] {
    const result = [...items];
    for (let i = result.length - 1; i > 0; i--) {
      const j = this.nextInt(0, i);
      const current = result[i] as T;
      result[i] = result[j] as T;
      result[j] = current;
    }
    return result;
  }
}

