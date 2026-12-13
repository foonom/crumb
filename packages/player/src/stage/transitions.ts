export type MotionMode = 'full' | 'reduced';

export const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

export interface MotionQuery {
  matches: boolean;
}

export type MatchMediaLike = (query: string) => MotionQuery;

/** Resolve the user's motion preference without requiring a browser. */
export function detectMotionMode(matchMedia?: MatchMediaLike): MotionMode {
  const query =
    matchMedia ??
    (typeof globalThis.matchMedia === 'function'
      ? globalThis.matchMedia.bind(globalThis)
      : undefined);
  if (query === undefined) {
    return 'full';
  }
  try {
    return query(REDUCED_MOTION_QUERY).matches ? 'reduced' : 'full';
  } catch {
    return 'full';
  }
}
