/** Longer than this between two pictures is a pause, not a slow picture. */
const PAUSE_MS = 1000;
const PUBLISH_MS = 500;
/** What the 1 % low looks back on. */
const WINDOW_MS = 10_000;
/** Room for the whole window at 600 pictures a second. */
const CAPACITY = 6000;

/** Pictures per second when `pictures` took `ms` milliseconds together. */
export const perSecond = (pictures: number, ms: number): number => (ms > 0 ? (pictures * 1000) / ms : 0);

/**
 * The 1 % low of the first `count` of the frame intervals in `sorted`, shortest first: the pictures per second of the
 * average of the slowest max(1, floor(count / 100)) of them.
 */
export function lowOf(sorted: Float64Array, count = sorted.length): number {
  if (count === 0) return 0;
  const worst = Math.max(1, Math.floor(count / 100));
  let sum = 0;
  for (let i = count - worst; i < count; i++) sum += sorted[i]!;
  return perSecond(worst, sum);
}

export interface FrameRate {
  /** Pictures per second over about the last half second. */
  fps: number;
  /** Average time between those pictures. */
  ms: number;
  /** The slowest 1 % of the last ten seconds, as pictures per second. */
  low: number;
}

/** Counts from the timestamps of the pictures drawn. Nothing is allocated from one picture to the next. */
export class FrameMeter {
  private readonly ring = new Float64Array(CAPACITY);
  private readonly sorted = new Float64Array(CAPACITY);
  private oldest = 0;
  private count = 0;
  private total = 0;
  private pictures = 0;
  private time = 0;
  private last: number | null = null;
  private readonly values: FrameRate = { fps: 0, ms: 0, low: 0 };

  /** A pause has passed: the time up to the next picture does not count. */
  skip(): void {
    this.last = null;
  }

  reset(): void {
    this.skip();
    this.oldest = this.count = this.total = this.pictures = this.time = 0;
  }

  /** Takes the time of a picture in milliseconds. Returns the values, at most twice a second, when they are to be shown. */
  add(now: number): Readonly<FrameRate> | null {
    const interval = this.last === null ? 0 : now - this.last;
    this.last = now;
    if (interval <= 0 || interval > PAUSE_MS) return null;
    if (this.count === CAPACITY) this.drop();
    this.ring[(this.oldest + this.count) % CAPACITY] = interval;
    this.count++;
    this.total += interval;
    while (this.total > WINDOW_MS) this.drop();
    this.pictures++;
    this.time += interval;
    if (this.time < PUBLISH_MS) return null;
    this.values.fps = perSecond(this.pictures, this.time);
    this.values.ms = this.time / this.pictures;
    this.values.low = this.low();
    this.pictures = this.time = 0;
    return this.values;
  }

  private drop(): void {
    this.total -= this.ring[this.oldest]!;
    this.oldest = (this.oldest + 1) % CAPACITY;
    this.count--;
  }

  private low(): number {
    const { count, sorted } = this;
    for (let i = 0; i < count; i++) sorted[i] = this.ring[(this.oldest + i) % CAPACITY]!;
    sorted.subarray(0, count).sort();
    return lowOf(sorted, count);
  }
}
