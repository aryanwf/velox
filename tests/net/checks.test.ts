import { describe, expect, it } from 'vitest';
import { SIM_DT } from '../../src/core/config';
import { Rng } from '../../src/core/rng';
import { loadTrack } from '../../src/core/tracks';
import { CIRCUITS } from '../../src/net/protocol';
import { STATE_BYTES, carState, decodeState, encodeState, type CarState } from '../../src/net/state';
import { CHECKS, checkState, newCheck, type Check } from '../../server/checks';
import { at, drive } from './drive';

const START = 5000;

/**
 * Sends a recording to the room as a browser would, and returns the verdicts that were not 'ok'. `clock` turns seconds
 * of driving into the stamp of the state, and `arrives` into the room time at which it gets there.
 */
function report(trackId: string, trace: CarState[], { rate = 20, seed = 1, clock = (t: number) => START + t * 1000, arrives = (time: number) => time + 40, send = (_: number): boolean => true, grid = 0 } = {}) {
  const track = loadTrack(trackId);
  const check = newCheck();
  const rng = new Rng(seed);
  const bytes = new Uint8Array(STATE_BYTES);
  const state = carState();
  const got = carState();
  const refused: string[] = [];
  let now = 0;
  for (let t = 0; t < trace.length * SIM_DT; t += (1 / rate) * rng.range(0.8, 1.2)) {
    if (!send(t)) continue;
    // A frame may show the car as it was up to a tenth of a second ago.
    at(trace, t - rng.next() * 0.02, state);
    state.time = clock(t);
    encodeState(state, bytes);
    decodeState(bytes, got);
    now = Math.max(now, arrives(got.time));
    const verdict = checkState(track, got, check, { start: START, now, grid: track.gridSlot(grid) });
    if (verdict !== 'ok') refused.push(`${verdict} at ${t.toFixed(2)} s, ${got.s.toFixed(0)} m, x ${got.x.toFixed(1)}, ${Math.hypot(got.speed, got.lateral).toFixed(0)} m/s`);
  }
  return refused;
}

describe.each(CIRCUITS)('Honest driving on %s', (id) => {
  const wild = drive({ track: id, seconds: 90, erratic: 3, car: 'muscle' });
  const slides = drive({ track: id, seconds: 90, erratic: 11, car: 'rally', slot: 7 });
  const fast = drive({ track: id, seconds: 90, pace: 110, skill: 0.95, car: 'hyper' });

  it('is never refused: crashes, resets and the fastest car', () => {
    // The drive is worth something only if it was rough and fast.
    expect(Math.max(...wild.map((s) => s.damage))).toBeGreaterThan(0.1);
    expect(Math.max(...fast.map((s) => s.speed))).toBeGreaterThan(55);
    for (const rate of [20, 10]) {
      for (const trace of [wild, fast]) expect(report(id, trace, { rate })).toEqual([]);
      expect(report(id, slides, { rate, grid: 7 })).toEqual([]);
    }
  });

  it('is never refused over a poor line or on a weak machine', () => {
    for (const trace of [wild, fast]) {
      // Nothing gets through for two seconds, then all of it at once.
      expect(report(id, trace, { arrives: (time) => (time > 20_000 && time < 22_000 ? 22_040 : time + 40) })).toEqual([]);
      // The connection is lost for eight seconds and the car drives on.
      expect(report(id, trace, { send: (t) => t < 30 || t > 38 })).toEqual([]);
      // Slow motion: the simulation manages half a second in each second.
      expect(report(id, trace, { clock: (t) => START + t * 2000 })).toEqual([]);
      // A browser clock that runs 0.3 s ahead of the room's, and one 2 s behind.
      expect(report(id, trace, { clock: (t) => START + 300 + t * 1000, arrives: (time) => time - 250 })).toEqual([]);
      expect(report(id, trace, { arrives: (time) => time + 2000 })).toEqual([]);
    }
  });
});

describe('What the room refuses', () => {
  const track = loadTrack('copperyard');
  const grid = track.gridSlot(0);
  const race = (now: number) => ({ start: START, now, grid });
  const state = (time: number, s: number, more: Partial<CarState> = {}) => ({ ...carState(), time, s, x: grid.x, ...more });
  /** A car that has driven honestly to 500 m by 20 s. */
  function driving(): Check {
    const check = newCheck();
    for (let t = 0; t <= 20_000; t += 500) expect(checkState(track, state(START + t, grid.s + (t * (500 - grid.s)) / 20_000), check, race(START + t))).toBe('ok');
    return check;
  }

  it.each([
    ['a jump ahead', state(25_050, 560)],
    ['a jump back', state(25_050, 440)],
    ['a lap skipped', state(25_050, 500 + track.length)],
    ['an impossible speed', state(25_050, 502, { speed: CHECKS.speed + 5 })],
    ['a car beyond the wall', state(25_050, 502, { x: 12 })],
    ['a time in the future', state(27_000, 520)],
    ['a time long gone by', state(22_000, 502)],
  ])('%s', (_, reported) => {
    const check = driving();
    const before = { ...check };
    expect(checkState(track, reported, check, race(25_100))).toBe('bad');
    expect(check).toEqual(before);
  });

  it('a car that is always a little too fast, once the slack is used up', () => {
    const check = driving();
    const verdicts = Array.from({ length: 100 }, (_, i) => checkState(track, state(25_050 + i * 50, 500 + (i + 1) * 9, { speed: 100 }), check, race(25_050 + i * 50)));
    expect(verdicts.filter((v) => v === 'ok').length).toBeLessThan(90);
    expect(verdicts).toContain('bad');
  });

  it('moving before the start signal', () => {
    for (const moved of [state(3000, grid.s + 3), state(3000, grid.s, { x: grid.x + 3 }), state(3000, grid.s, { speed: 6 })]) {
      expect(checkState(track, moved, newCheck(), race(3000))).toBe('bad');
    }
    expect(checkState(track, state(3000, grid.s + 0.5), newCheck(), race(3000))).toBe('ok');
  });

  it('drops without blame what is merely old or repeated', () => {
    const check = driving();
    expect(checkState(track, state(check.time, 500), check, race(25_100))).toBe('stale');
    expect(checkState(track, state(check.time - 20, 500), check, race(25_100))).toBe('stale');
    expect(checkState(track, state(25_100, 510), check, race(36_000))).toBe('stale');
  });

  it('measures from the grid when it remembers nothing, as after a restart', () => {
    expect(checkState(track, state(25_000, 1000), newCheck(), race(25_000))).toBe('ok');
    expect(checkState(track, state(25_000, 3000), newCheck(), race(25_000))).toBe('bad');
  });
});
