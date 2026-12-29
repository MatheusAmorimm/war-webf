import type { RngPort } from '@/domain/ports';

// RN-37: Cryptographically secure RNG using rejection sampling to avoid modulo bias.
export class CryptoRng implements RngPort {
  private readonly buffer = new Uint32Array(1);

  private nextUint32(): number {
    crypto.getRandomValues(this.buffer);
    return this.buffer[0] ?? 0;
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

