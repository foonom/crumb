import type { ProgressStore } from './types';

export interface MemoryProgressStore extends ProgressStore {
  snapshot(): string[];
}

/** In-memory read-progress store used by tests and the headless harness. */
export function createMemoryProgressStore(initial: Iterable<string> = []): MemoryProgressStore {
  const seen = new Set(initial);

  return {
    isSeen(key: string): boolean {
      return seen.has(key);
    },
    markSeen(key: string): void {
      seen.add(key);
    },
    reset(): void {
      seen.clear();
    },
    snapshot(): string[] {
      return [...seen];
    },
  };
}
