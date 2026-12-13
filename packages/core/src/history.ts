/** Append an entry and drop the oldest entries beyond the cap. */
export function pushCapped<T>(entries: T[], entry: T, cap: number): void {
  if (cap <= 0) {
    return;
  }
  entries.push(entry);
  if (entries.length > cap) {
    entries.splice(0, entries.length - cap);
  }
}

/** Keep entries up to and including the given index; return the retained slice. */
export function truncateAfter<T>(entries: readonly T[], index: number): T[] {
  if (index < 0) {
    return [];
  }
  return entries.slice(0, index + 1);
}
