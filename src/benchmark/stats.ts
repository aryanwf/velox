import { lowOf, perSecond } from '../ui/frameMeter';

/** Share 0..1 of the way through sorted values, between the two nearest ones. */
export function percentile(sorted: ArrayLike<number>, share: number): number {
  if (sorted.length === 0) return 0;
  const at = (sorted.length - 1) * share;
  const below = Math.floor(at);
  const low = sorted[below]!;
  return low + ((sorted[Math.min(sorted.length - 1, below + 1)]! - low) * (at - below));
}

export interface Spread {
  readonly median: number;
  readonly p95: number;
}

const ascending = (values: readonly number[]): Float64Array => Float64Array.from(values).sort();

export function spread(values: readonly number[]): Spread {
  const sorted = ascending(values);
  return { median: percentile(sorted, 0.5), p95: percentile(sorted, 0.95) };
}

export const mean = (values: readonly number[]): number => (values.length === 0 ? 0 : values.reduce((a, b) => a + b, 0) / values.length);

/** Frames per second over all of the frame intervals, in milliseconds. */
export const averageFps = (intervals: readonly number[]): number => perSecond(intervals.length, intervals.reduce((a, b) => a + b, 0));

/** The same 1 % low as the frame rate display shows, over all of the intervals. */
export const lowFps = (intervals: readonly number[]): number => lowOf(ascending(intervals));

/**
 * How many refreshes of the screen a typical frame takes, 1 to `most`, when the frames are tied to them: 1 is the full
 * rate, 2 such as 30 frames a second on a 60 Hz screen. Null when they are not.
 */
export function refreshSteps(medianFrame: number, refresh: number | null, most = 3): number | null {
  if (refresh === null || refresh <= 0) return null;
  const interval = 1000 / refresh;
  const steps = Math.round(medianFrame / interval);
  return steps >= 1 && steps <= most && Math.abs(medianFrame - steps * interval) <= interval * 0.05 ? steps : null;
}

/**
 * Whether a quarter of the frames or more come clearly faster than the screen was found to refresh while nothing was
 * drawn. It then has no fixed rate, as with a variable refresh rate.
 */
export function fasterThanRefresh(intervals: readonly number[], refresh: number | null): boolean {
  if (refresh === null || refresh <= 0 || intervals.length === 0) return false;
  return percentile(ascending(intervals), 0.25) < (1000 / refresh) * 0.9;
}
