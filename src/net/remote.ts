/**
 * Another player's car, shown a little in the past: between the states that have arrived, or for a moment past the
 * newest. Nothing here allocates after the constructor.
 */
import { STATE_RATE } from './protocol';
import { carState, copyState, type CarState } from './state';

const CAPACITY = 64;
/** Bounds of the delay behind the fastest arrivals, ms. */
export const DELAY = { min: 60, max: 250 } as const;
const MARGIN = 10;
/** Longest guess past the newest state, ms. */
export const EXTRAPOLATE = 250;
/** Arrival times are judged over this long, twice over, ms. */
const WINDOW = 5000;
/** A state this old on arrival, ms, was held up or replayed, and says nothing about the line. */
const OLD = 2000;
/** A delay this far from where it should be is set, not slid. */
const LAG_SNAP = 500;
/** States further apart than this are not joined, ms. */
const GAP = 1500;
/** A correction fades with this time constant, ms, but no faster than CATCH_UP m/s. Beyond SNAP metres it is not hidden. */
const BLEND = 150;
const CATCH_UP = 60;
const SNAP = 40;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const angle = (a: number) => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Position between two places with their velocities, `t` 0..1 of `seconds`. */
function hermite(a: number, va: number, b: number, vb: number, t: number, seconds: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * a + (t3 - 2 * t2 + t) * seconds * va + (3 * t2 - 2 * t3) * b + (t3 - t2) * seconds * vb;
}

export class RemoteCar {
  /** Room time that the last sample showed. */
  at = -Infinity;
  /** Delay behind the fastest arrivals that is being aimed at, ms. */
  delay = 0;
  private readonly ring: readonly CarState[] = Array.from({ length: CAPACITY }, carState);
  private head = 0;
  private count = 0;
  private lag = NaN;
  private clock = NaN;
  private since = 0;
  private least = Infinity;
  private most = -Infinity;
  private leastBefore = Infinity;
  private mostBefore = -Infinity;
  private offS = 0;
  private offX = 0;
  private offYaw = 0;
  private readonly old = carState();
  private readonly fresh = carState();

  /** `progress` is Track.progress of the track raced on; `rate` the states a second that the room asks for. */
  constructor(
    private readonly progress: (s: number, x: number) => number,
    public rate: number = STATE_RATE.standard,
  ) {}

  /** Room time of the newest state. */
  get newest(): number {
    return this.count === 0 ? -Infinity : this.ring[this.head]!.time;
  }

  reset(): void {
    this.head = this.count = this.offS = this.offX = this.offYaw = this.delay = 0;
    this.lag = this.clock = NaN;
    this.at = this.most = this.mostBefore = -Infinity;
    this.least = this.leastBefore = Infinity;
  }

  /** A state has arrived at room time `now`. False if it is not newer than the newest one. */
  push(state: CarState, now: number): boolean {
    if (this.count > 0 && state.time <= this.ring[this.head]!.time) return false;
    if (now - state.time <= OLD) this.judge(now - state.time, now);
    const shown = this.count > 0 && Number.isFinite(this.at);
    if (shown) this.raw(this.at, this.old);
    this.head = (this.head + 1) % CAPACITY;
    this.count = Math.min(CAPACITY, this.count + 1);
    copyState(state, this.ring[this.head]!);
    if (!shown) return true;
    // What is on screen stays where it is, and the difference fades.
    this.raw(this.at, this.fresh);
    this.offS += this.old.s - this.fresh.s;
    this.offX += this.old.x - this.fresh.x;
    this.offYaw = angle(this.offYaw + this.old.yaw - this.fresh.yaw);
    if (Math.abs(this.offS) > SNAP) this.offS = this.offX = this.offYaw = 0;
    return true;
  }

  /** Writes the car as it should be drawn at room time `now`. False while nothing has arrived. */
  sample(now: number, out: CarState): boolean {
    if (this.count === 0) return false;
    const dt = Number.isNaN(this.clock) ? 0 : Math.max(0, now - this.clock);
    this.clock = now;
    const transit = Math.min(this.least, this.leastBefore);
    // Nothing fresh yet: the car is where it was last heard of.
    if (transit === Infinity) {
      this.at = Math.max(this.at, this.ring[this.head]!.time);
      this.raw(this.at, out);
      return true;
    }
    const jitter = Math.max(this.most, this.mostBefore) - transit;
    this.delay = clamp(1000 / this.rate + jitter + MARGIN, DELAY.min, DELAY.max);
    const wanted = transit + this.delay;
    // Falls back quickly when arrivals get uneven, and catches up slowly.
    const off = wanted - this.lag;
    this.lag = Number.isNaN(off) || Math.abs(off) > LAG_SNAP ? wanted : this.lag + clamp(off, -0.05 * dt, 0.25 * dt);
    this.at = Math.max(this.at, now - this.lag);
    this.raw(this.at, out);
    const share = 1 - Math.exp(-dt / BLEND);
    const most = (CATCH_UP * dt) / 1000;
    this.offS -= clamp(this.offS * share, -most, most);
    this.offX -= this.offX * share;
    this.offYaw -= this.offYaw * share;
    out.s += this.offS;
    out.x += this.offX;
    out.yaw += this.offYaw;
    return true;
  }

  private judge(late: number, now: number): void {
    if (now - this.since > WINDOW) {
      this.since = now;
      this.leastBefore = this.least;
      this.mostBefore = this.most;
      this.least = Infinity;
      this.most = -Infinity;
    }
    this.least = Math.min(this.least, late);
    this.most = Math.max(this.most, late);
  }

  private raw(time: number, out: CarState): void {
    let b = this.ring[this.head]!;
    if (time >= b.time) {
      copyState(b, out);
      const ahead = Math.min(time - b.time, EXTRAPOLATE) / 1000;
      out.s += b.speed * this.progress(b.s, b.x) * ahead;
      out.x += b.lateral * ahead;
      out.yaw += b.yawRate * ahead;
      return;
    }
    for (let back = 1; back < this.count; back++) {
      const a = this.ring[(this.head - back + CAPACITY) % CAPACITY]!;
      if (a.time > time) {
        b = a;
        continue;
      }
      if (b.time - a.time > GAP) break;
      const t = (time - a.time) / (b.time - a.time);
      const seconds = (b.time - a.time) / 1000;
      copyState(t < 0.5 ? a : b, out);
      out.time = time;
      out.s = hermite(a.s, a.speed * this.progress(a.s, a.x), b.s, b.speed * this.progress(b.s, b.x), t, seconds);
      out.x = hermite(a.x, a.lateral, b.x, b.lateral, t, seconds);
      out.yaw = a.yaw + angle(b.yaw - a.yaw) * t;
      out.speed = lerp(a.speed, b.speed, t);
      out.lateral = lerp(a.lateral, b.lateral, t);
      out.yawRate = lerp(a.yawRate, b.yawRate, t);
      out.steer = lerp(a.steer, b.steer, t);
      out.throttle = lerp(a.throttle, b.throttle, t);
      out.brake = lerp(a.brake, b.brake, t);
      out.roll = lerp(a.roll, b.roll, t);
      out.pitch = lerp(a.pitch, b.pitch, t);
      out.bob = lerp(a.bob, b.bob, t);
      for (let i = 0; i < 4; i++) out.slip[i] = lerp(a.slip[i]!, b.slip[i]!, t);
      return;
    }
    copyState(b, out);
  }
}
