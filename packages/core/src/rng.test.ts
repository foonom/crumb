import { describe, expect, it } from 'vitest';

import { createRng, randomAt } from './rng';

describe('seeded RNG', () => {
  it('produces the same sequence for the same seed', () => {
    const first = createRng(42);
    const second = createRng(42);
    const firstSequence = Array.from({ length: 8 }, () => first.random());
    const secondSequence = Array.from({ length: 8 }, () => second.random());
    expect(firstSequence).toEqual(secondSequence);
    expect(first.counter).toBe(8);
    expect(second.counter).toBe(8);
  });

  it('resumes from a serialized seed and counter', () => {
    const original = createRng(7);
    for (let index = 0; index < 5; index += 1) {
      original.random();
    }
    const restored = createRng(original.seed, original.counter);
    expect(restored.random()).toBe(original.random());
    expect(restored.counter).toBe(original.counter);
  });

  it('differs across seeds', () => {
    expect(randomAt(1, 0)).not.toBe(randomAt(2, 0));
  });

  it('treats chance(0) as never and chance(1) as always', () => {
    const rng = createRng(9);
    expect(rng.chance(0)).toBe(false);
    expect(rng.chance(1)).toBe(true);
  });

  it('rejects non-finite probabilities', () => {
    const rng = createRng(9);
    expect(() => rng.chance(Number.NaN)).toThrow(RangeError);
  });
});
