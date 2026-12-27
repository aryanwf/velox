/** Shares of the full resolution. Few and fixed, because each change allocates all render targets again. */
export const RESOLUTION_STEPS = [1, 0.87, 0.75, 0.65, 0.56] as const;

const WINDOW = 45;
/** Milliseconds per frame. 60 fps is 16.7; screens are never exact. */
const TOO_SLOW = 17.6;
const FAST_ENOUGH = 17.2;
/** Seconds of smooth driving before a sharper picture is tried, doubled each time that fails. */
const PATIENCE = 6;
const MAX_PATIENCE = 96;
/** A drop within this many seconds of a raise means the raise was a mistake. */
const REGRET = 4;

/**
 * Lowers the resolution when frames take too long, and raises it again with care. On a 60 Hz screen a fast frame looks
 * the same as one that just made it, so the only way to find out is to try.
 */
export class ResolutionGovernor {
  private readonly times: number[] = [];
  private index = 0;
  private smooth = 0;
  private patience = PATIENCE;
  private sinceRaise = Number.POSITIVE_INFINITY;
  /** Frame time before the last drop, to see whether it helped. */
  private before = 0;
  private pause = 0;

  get scale(): number {
    return RESOLUTION_STEPS[this.index]!;
  }

  /** Feed the time between two frames in milliseconds. Returns true when `scale` has changed. */
  frame(ms: number): boolean {
    // A hidden tab, a loading hitch or a restart says nothing about the resolution.
    if (ms <= 0 || ms > 100) {
      this.times.length = 0;
      return false;
    }
    const seconds = ms / 1000;
    this.sinceRaise += seconds;
    this.pause = Math.max(0, this.pause - seconds);
    this.times.push(ms);
    if (this.times.length < WINDOW) return false;
    const typical = [...this.times].sort((a, b) => a - b)[WINDOW >> 1]!;
    const spent = this.times.reduce((a, b) => a + b, 0) / 1000;
    this.times.length = 0;

    if (this.before > 0) {
      const helped = typical < this.before * 0.95;
      this.before = 0;
      if (!helped && typical > TOO_SLOW) {
        // The processor is the bottleneck: a blurry picture would gain nothing.
        this.pause = 30;
        return this.move(-1);
      }
    }
    if (typical > TOO_SLOW) {
      this.smooth = 0;
      if (this.pause > 0) return false;
      if (this.sinceRaise < REGRET) this.patience = Math.min(MAX_PATIENCE, this.patience * 2);
      const changed = this.move(1);
      if (changed) this.before = typical;
      return changed;
    }
    this.smooth = typical < FAST_ENOUGH ? this.smooth + spent : 0;
    if (this.smooth < this.patience) return false;
    this.smooth = 0;
    this.sinceRaise = 0;
    return this.move(-1);
  }

  private move(by: number): boolean {
    const next = Math.min(RESOLUTION_STEPS.length - 1, Math.max(0, this.index + by));
    if (next === this.index) return false;
    this.index = next;
    return true;
  }
}
