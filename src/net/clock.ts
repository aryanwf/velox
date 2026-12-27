/** The room's clock as a browser estimates it from pings. All times in ms; `local` is any steady clock of the browser. */

const SAMPLES = 16;
/** While locked, the estimate is corrected by at most this share of the time that passes. */
const SLEW = 0.05;
/** A correction this large cannot wait: the machine slept, or the room was restarted. */
const LOST = 2000;

export class ClockSync {
  /** Keeps the estimate from jumping: set during a race. */
  locked = false;
  private readonly trips = new Float64Array(SAMPLES);
  private readonly offsets = new Float64Array(SAMPLES);
  private count = 0;
  private offset = 0;
  private target = 0;
  private local = 0;
  private last = -Infinity;

  /** True after the first answered ping. */
  get synced(): boolean {
    return this.count > 0;
  }

  /** Shortest recent round trip to the room, or null before the first. */
  get roundTrip(): number | null {
    return this.count === 0 ? null : this.trips[this.best()]!;
  }

  /** A first idea of the room time, before any ping: late by the time the message took. */
  guess(room: number, local: number): void {
    if (this.count === 0) this.offset = this.target = room - local;
  }

  /** A ping sent at `sent` was answered with `room` and arrived at `local`. */
  sample(sent: number, local: number, room: number): void {
    const trip = local - sent;
    if (!(trip >= 0)) return;
    const i = this.count++ % SAMPLES;
    this.trips[i] = trip;
    this.offsets[i] = room + trip / 2 - local;
    this.target = this.offsets[this.best()]!;
    // The first answer replaces the guess at once, also in the middle of a race.
    if (this.count === 1) this.offset = this.target;
  }

  now(local: number): number {
    const most = Math.max(0, local - this.local) * SLEW;
    const error = this.target - this.offset;
    this.local = local;
    this.offset += !this.locked || Math.abs(error) > LOST ? error : Math.min(most, Math.max(-most, error));
    const time = local + this.offset;
    this.last = this.locked ? Math.max(this.last, time) : time;
    return this.last;
  }

  /** The sample with the shortest round trip is the one that can be the least wrong. */
  private best(): number {
    let best = 0;
    for (let i = 1; i < Math.min(this.count, SAMPLES); i++) if (this.trips[i]! < this.trips[best]!) best = i;
    return best;
  }
}
