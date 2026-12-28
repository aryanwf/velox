/**
 * Finds out from real driving that a graphics level was too high, without any test drawing or loading. A slow picture
 * alone says little: a screen held at 30 pictures a second, as by an energy saver, looks the same. So after a slow
 * stretch, at the next pause or results screen, a few pictures are left out. Only if the frames then come clearly faster
 * is it the drawing that takes the time. Behind the results the cars drive on, so there it shows as a short hitch: that
 * is why there are never more than a few such looks.
 */

/** Live driving, the pause or results screen, or anything else. */
export type DrivePhase = 'driving' | 'menu' | 'other';

/** Milliseconds. */
const SLOW = 22;
const SCREEN_FINE = 18;
/** Driving that has to be judged, and over half of it has to be in slow frames. */
const ENOUGH = 45_000;
/** Left out at the start of every run. */
const SKIP = 5000;
/** A longer gap means that nothing ran, as in a hidden tab. */
const STOPPED = 1000;
/** Frames: until the menu is there, then pictures left out before and while the screen is timed. */
const WAIT = 30;
const SETTLE = 4;
const TIMED = 20;
/** Looks that leave pictures out, in one page load. One that is cut short counts too. */
const LOOKS = 2;

export class SlowDriveWatch {
  private skip = SKIP;
  private total = 0;
  private slow = 0;
  private probe = 0;
  private looks = 0;
  private readonly times = new Float64Array(TIMED);
  private done = false;

  /** `confirmed` is called once at most. */
  constructor(private readonly confirmed: () => void) {}

  /** A run has started. */
  restart(): void {
    this.skip = SKIP;
  }

  /** The picture on the screen is gone, as after a change of window size. */
  interrupt(): void {
    this.probe = 0;
  }

  /** Once per frame with the time since the last one. True when this picture is to be left out. */
  frame(ms: number, phase: DrivePhase): boolean {
    if (this.done) return false;
    const ran = ms > 0 && ms <= STOPPED;
    if (phase !== 'menu' || !ran) {
      this.probe = 0;
      if (phase === 'driving' && ran) {
        if (this.skip > 0) this.skip -= ms;
        else {
          this.total += ms;
          if (ms > SLOW) this.slow += ms;
        }
      }
      return false;
    }
    if (this.total < ENOUGH) return false;
    if (this.slow * 2 <= this.total) {
      this.total = this.slow = 0;
      return false;
    }
    const frame = this.probe++;
    if (frame < WAIT) return false;
    if (frame === WAIT && ++this.looks > LOOKS) {
      this.done = true;
      return false;
    }
    const at = frame - WAIT - SETTLE;
    if (at >= 0) this.times[at] = ms;
    if (at < TIMED - 1) return true;
    this.times.sort();
    this.probe = this.total = this.slow = 0;
    if (this.times[TIMED >> 1]! <= SCREEN_FINE) {
      this.done = true;
      this.confirmed();
    }
    return false;
  }
}
