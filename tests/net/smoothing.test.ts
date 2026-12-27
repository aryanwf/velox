import { describe, expect, it } from 'vitest';
import { Rng } from '../../src/core/rng';
import { ClockSync } from '../../src/net/clock';
import { DELAY, EXTRAPOLATE, RemoteCar } from '../../src/net/remote';
import { loadTrack } from '../../src/core/tracks';
import { STATE_BYTES, carState, decodeState, encodeState } from '../../src/net/state';
import { at, drive } from './drive';

describe('Clock of the room', () => {
  /** The room's clock is `local + offset`; pings are answered after uneven trips. */
  function pings(clock: ClockSync, offset: number, count: number, delay: number, jitter: number, from = 0) {
    const rng = new Rng(4);
    let local = from;
    for (let i = 0; i < count; i++, local += 1000) {
      const out = delay + rng.next() * jitter;
      const back = delay + rng.next() * jitter;
      clock.sample(local, local + out + back, local + out + offset);
    }
    return local + 1000;
  }

  it.each([15, 40, 75, 125])('is found to within half the jitter over %i ms each way', (delay) => {
    const clock = new ClockSync();
    expect(clock.synced).toBe(false);
    const local = pings(clock, 5_000_000, 12, delay, 60);
    expect(Math.abs(clock.now(local) - local - 5_000_000)).toBeLessThan(30);
    expect(clock.roundTrip).toBeGreaterThanOrEqual(2 * delay);
    expect(clock.roundTrip).toBeLessThan(2 * delay + 60);
  });

  it('takes the first answer at once, locked or not', () => {
    const clock = new ClockSync();
    clock.guess(900, 0);
    clock.locked = true;
    expect(clock.now(0)).toBe(900);
    clock.sample(0, 100, 950);
    expect(clock.now(100)).toBe(1000);
  });

  it('never goes back once locked, and corrects itself slowly', () => {
    const clock = new ClockSync();
    let local = pings(clock, 1000, 4, 50, 0);
    let last = clock.now(local);
    clock.locked = true;
    // A much better answer says that the room is 300 ms behind what was thought.
    clock.sample(local, local + 2, local + 1 + 700);
    for (let i = 0; i < 600; i++) {
      local += 16;
      const now = clock.now(local);
      expect(now - last).toBeGreaterThanOrEqual(15.1);
      expect(now - last).toBeLessThanOrEqual(16.9);
      last = now;
    }
    expect(Math.abs(last - local - 700)).toBeLessThan(1);
  });
});

/** A car at 50 m/s that weaves, sent `rate` times a second and shown at 60 frames a second. */
function watch(line: { delay: number; jitter?: number; stall?: [from: number, length: number]; loss?: number }, rate = 20, seconds = 20, rest = Infinity) {
  const rng = new Rng(9);
  const truth = (ms: number) => ({ s: (50 * Math.min(ms, rest)) / 1000, x: 2 * Math.sin(Math.min(ms, rest) / 700) });
  const car = new RemoteCar(() => 1, rate);
  const queue: { at: number; time: number }[] = [];
  const out = carState();
  const shown: { s: number; error: number; lag: number; delay: number; moved: number; to: number }[] = [];
  let next = 0;
  let last = 0;
  let before: number | null = null;
  for (let now = 0; now < seconds * 1000; now += 1000 / 60) {
    for (; next <= now; next += 1000 / rate) {
      if (rng.chance(line.loss ?? 0)) continue;
      let at = next + line.delay + rng.next() * (line.jitter ?? 0);
      if (line.stall && next >= line.stall[0] && next < line.stall[0] + line.stall[1]) at = line.stall[0] + line.stall[1] + line.delay;
      last = Math.max(last, at);
      queue.push({ at: last, time: Math.round(next) });
    }
    while (queue.length && queue[0]!.at <= now) {
      const { at, time } = queue.shift()!;
      const { s, x } = truth(time);
      const moving = time < rest ? 1 : 0;
      car.push({ ...carState(), time, s, x, speed: 50 * moving, lateral: (2 / 0.7) * Math.cos(time / 700) * moving }, at);
    }
    if (!car.sample(now, out)) continue;
    const real = truth(car.at);
    shown.push({ s: out.s, error: Math.hypot(out.s - real.s, out.x - real.x), lag: now - car.at, delay: car.delay, moved: before === null ? 0 : out.s - before, to: car.at });
    before = out.s;
  }
  // The first second is spent filling the buffer.
  return shown.slice(60);
}

const worst = (values: number[]) => Math.max(...values);

describe("Another player's car", () => {
  it.each([[15, 20], [40, 20], [75, 20], [125, 20], [15, 10], [125, 10]])('follows closely with %i ms to the room at %i states a second', (delay, rate) => {
    const shown = watch({ delay, jitter: delay / 2 }, rate);
    expect(worst(shown.map((f) => f.error))).toBeLessThan(0.25);
    for (const { lag, moved } of shown) {
      expect(lag).toBeLessThan(delay * 1.5 + DELAY.max);
      // Always forwards, never in a jump.
      expect(moved).toBeGreaterThan(0);
      expect(moved).toBeLessThan(1.4);
    }
  });

  it('waits longer for uneven arrivals, and for fewer states', () => {
    const calm = watch({ delay: 40 }).at(-1)!.delay;
    expect(calm).toBeGreaterThanOrEqual(DELAY.min);
    expect(calm).toBeLessThan(90);
    expect(watch({ delay: 40 }, 10).at(-1)!.delay).toBeGreaterThan(calm + 40);
    expect(watch({ delay: 40, jitter: 100 }).at(-1)!.delay).toBeGreaterThan(calm + 70);
    expect(watch({ delay: 40, jitter: 900 }).at(-1)!.delay).toBe(DELAY.max);
  });

  it('copes with lost states', () => {
    const shown = watch({ delay: 40, jitter: 20, loss: 0.2 });
    expect(worst(shown.map((f) => f.error))).toBeLessThan(0.5);
    expect(worst(shown.map((f) => f.moved))).toBeLessThan(1.4);
  });

  it('guesses for a moment when nothing arrives, then holds, and returns without a jump', () => {
    const shown = watch({ delay: 40, stall: [8000, 700] });
    const stalled = shown.filter((f) => f.to > 8000 && f.to < 8600);
    // At most 250 ms past the newest state at 50 m/s, and then it stands.
    expect(worst(stalled.map((f) => f.s))).toBeLessThanOrEqual((50 * (8000 + EXTRAPOLATE)) / 1000);
    expect(stalled.some((f) => f.moved === 0)).toBe(true);
    for (const { moved } of shown) {
      expect(moved).toBeGreaterThan(-0.2);
      // Catching up is fast driving, not a leap: 60 m/s on top of its own speed.
      expect(moved).toBeLessThan(2.4);
    }
    expect(worst(shown.slice(-300).map((f) => f.error))).toBeLessThan(0.1);
  });

  it('goes straight to the place after a long silence', () => {
    const shown = watch({ delay: 40, stall: [8000, 3000] });
    expect(worst(shown.map((f) => f.moved))).toBeGreaterThan(20);
    expect(worst(shown.slice(-300).map((f) => f.error))).toBeLessThan(0.1);
  });

  it('stands still for a car that has stopped', () => {
    const shown = watch({ delay: 40 }, 20, 10, 5000);
    for (const { s } of shown.slice(-120)) expect(s).toBeCloseTo(250, 1);
  });

  /** A car at 50 m/s that sends again from 60 s on, after whatever arrived before. Returns the last picture. */
  function back(car: RemoteCar) {
    const out = carState();
    let sent = 60_000;
    for (let now = 60_000; now < 62_000; now += 1000 / 60) {
      if (now >= sent + 40) {
        car.push({ ...carState(), time: sent, s: sent / 20, speed: 50 }, now);
        sent += 50;
      }
      if (car.sample(now, out)) expect(out.s).toBeLessThanOrEqual(62_000 / 20);
    }
    return { out, behind: 62_000 - car.at };
  }

  it('shows a car replayed from long ago where it was, and is not slowed by it', () => {
    const car = new RemoteCar(() => 1);
    const out = carState();
    car.push({ ...carState(), time: 1000, s: 50, speed: 50 }, 60_000);
    expect(car.sample(60_000, out)).toBe(true);
    expect(out.s).toBe(50);
    const { out: now, behind } = back(car);
    expect(behind).toBeLessThan(200);
    expect(now.s).toBeCloseTo(car.at / 20, 0);
    expect(car.delay).toBeLessThan(100);
  });

  it('does not stay behind after a first state that was late', () => {
    const car = new RemoteCar(() => 1);
    car.push({ ...carState(), time: 58_500, s: 2925, speed: 50 }, 60_000);
    car.sample(60_000, carState());
    expect(back(car).behind).toBeLessThan(400);
  });

  it('takes nothing old or twice, and forgets on reset', () => {
    const car = new RemoteCar(() => 1);
    const out = carState();
    expect(car.sample(0, out)).toBe(false);
    expect(car.push({ ...carState(), time: 100, s: 5 }, 120)).toBe(true);
    expect(car.push({ ...carState(), time: 100, s: 9 }, 121)).toBe(false);
    expect(car.push({ ...carState(), time: 90, s: 9 }, 122)).toBe(false);
    expect(car.sample(200, out)).toBe(true);
    expect(out.s).toBe(5);
    car.reset();
    expect(car.sample(300, out)).toBe(false);
  });
});

describe('A car that crashes and slides', () => {
  const track = loadTrack('copperyard');
  const trace = drive({ track: track.id, seconds: 60, erratic: 3, car: 'muscle' });

  it.each([[20, 30], [20, 80], [20, 150], [20, 250], [10, 30], [10, 80], [10, 150], [10, 250]])('is shown close to where it was, at %i states a second and %i ms', (rate, delay) => {
    const rng = new Rng(2);
    const remote = new RemoteCar((s, x) => track.progress(s, x), rate);
    const queue: { at: number; time: number }[] = [];
    const [state, shown, truth] = [carState(), carState(), carState()];
    const errors: number[] = [];
    const bytes = new Uint8Array(STATE_BYTES);
    let next = 0;
    let last = 0;
    for (let now = 0; now < 60_000; now += 1000 / 60) {
      for (; next <= now; next += 1000 / rate) {
        last = Math.max(last, next + delay + rng.next() * (delay / 2));
        queue.push({ at: last, time: Math.round(next) });
      }
      while (queue.length && queue[0]!.at <= now) {
        const { at: arrived, time } = queue.shift()!;
        at(trace, time / 1000, state);
        state.time = time;
        encodeState(state, bytes);
        decodeState(bytes, state);
        remote.push(state, arrived);
      }
      if (!remote.sample(now, shown) || now < 1000) continue;
      at(trace, remote.at / 1000, truth);
      errors.push(Math.hypot(shown.s - truth.s, shown.x - truth.x));
    }
    errors.sort((a, b) => a - b);
    const [p50, p95, max] = [0.5, 0.95, 1].map((q) => errors[Math.floor(q * (errors.length - 1))]!) as [number, number, number];
    if (process.env['NET_REPORT']) console.log(`rough driving, ${rate} states/s, ${delay} ms: error p50 ${p50.toFixed(3)} m, p95 ${p95.toFixed(3)} m, max ${max.toFixed(2)} m`);
    expect(p95).toBeLessThan(rate === 20 ? 0.15 : 0.3);
    expect(max).toBeLessThan(2);
  });
});
