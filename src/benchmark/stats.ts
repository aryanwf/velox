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
export const averageFps = (intervals: readonly number[]): number => (mean(intervals) > 0 ? 1000 / mean(intervals) : 0);

/** The 1 % low: frames per second of the average of the slowest max(1, floor(n / 100)) frame intervals. */
export function lowFps(intervals: readonly number[]): number {
  if (intervals.length === 0) return 0;
  const sorted = ascending(intervals);
  const worst = Math.max(1, Math.floor(sorted.length / 100));
  let sum = 0;
  for (let i = sorted.length - worst; i < sorted.length; i++) sum += sorted[i]!;
  return (worst * 1000) / sum;
}

/** Whether the screen's refresh rate is what holds the frame rate back: the frames come just as fast as it shows them. */
export function refreshCapped(medianFrame: number, refresh: number | null): boolean {
  if (refresh === null || refresh <= 0) return false;
  const interval = 1000 / refresh;
  return Math.abs(medianFrame - interval) <= interval * 0.05;
}
