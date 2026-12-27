/** Metres a car may creep about and still count as standing. */
const ROOM = 1.5;
const PATIENCE = 3;
/** Changing between forwards and backwards takes a moment without any throttle. */
const PAUSE = 0.6;

/** Notices when the player tries to drive and gets nowhere, forwards or backwards. */
export class Stuck {
  private s = 0;
  private x = 0;
  private since = 0;
  private tried = 0;
  private last = Infinity;

  /** Starts counting again at the next update. */
  reset(): void {
    this.last = Infinity;
  }

  /** `trying` while the car is told to move. Returns whether it has been in vain for a while. */
  update(time: number, s: number, x: number, trying: boolean): boolean {
    // Time runs backwards in a rewind and in a new run.
    if (time < this.last && this.last !== Infinity) this.reset();
    if (this.last === Infinity || Math.hypot(s - this.s, x - this.x) > ROOM) {
      this.s = s;
      this.x = x;
      this.since = time;
    }
    this.last = time;
    if (trying) this.tried = time;
    else if (time - this.tried > PAUSE || time < this.tried) this.since = time;
    return time - this.since >= PATIENCE;
  }
}
