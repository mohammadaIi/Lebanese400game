import { randomInt } from 'node:crypto';
import type { Rng } from '@l400/engine';

/**
 * Cryptographically secure randomness for shuffling (spec §16.2).
 * node:crypto randomInt uses rejection sampling, so it is unbiased.
 */
export const secureRng: Rng = {
  int: (maxExclusive) => randomInt(maxExclusive),
};
