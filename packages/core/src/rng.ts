/**
 * Counter-based seeded PRNG.
 *
 * The seed plus counter fully describe the generator state, so a save can
 * restore the exact stream without serializing internal words. Every call
 * advances the counter; rewinding restores both fields from the snapshot.
 */

export interface RngState {
  seed: number;
  counter: number;
}

export interface Rng extends RngState {
  random(): number;
  chance(probability: number): boolean;
}

/** splitmix32 finalizer, mixed with the counter for each draw. */
function mix32(value: number): number {
  let x = value >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x21f0aaad) >>> 0;
  x = Math.imul(x ^ (x >>> 15), 0x735a2d97) >>> 0;
  return (x ^ (x >>> 15)) >>> 0;
}

const GOLDEN_GAMMA = 0x9e3779b9;

export function randomAt(seed: number, counter: number): number {
  const mixed = (seed + Math.imul(counter, GOLDEN_GAMMA)) >>> 0;
  return mix32(mixed) / 0x1_0000_0000;
}

export function createRng(seed = 1, counter = 0): Rng {
  const state: RngState = { seed: seed >>> 0, counter };

  return {
    get seed() {
      return state.seed;
    },
    get counter() {
      return state.counter;
    },
    random(): number {
      const value = randomAt(state.seed, state.counter);
      state.counter += 1;
      return value;
    },
    chance(probability: number): boolean {
      if (!Number.isFinite(probability)) {
        throw new RangeError('chance() requires a finite probability.');
      }
      return this.random() < Math.min(Math.max(probability, 0), 1);
    },
  };
}

export function cloneRngState(state: RngState): RngState {
  return { seed: state.seed, counter: state.counter };
}
