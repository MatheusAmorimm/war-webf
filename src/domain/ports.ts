export interface RngPort {
  /** Returns a uniform integer in [minInclusive, maxInclusive]. */
  nextInt(minInclusive: number, maxInclusive: number): number;
  /** Returns a new shuffled array without mutating the input. */
  shuffle<T>(items: readonly T[]): T[];
}

