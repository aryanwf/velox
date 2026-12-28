import { describe, expect, it } from 'vitest';
import { CHUNK_LENGTH, ORIGIN_STEP, SIM_DT } from '../src/core/config';
import { FixedClock } from '../src/core/loop';
import { parseParams } from '../src/core/params';
import { Rng } from '../src/core/rng';
import { PATH_SAMPLES, RoadSpace } from '../src/core/space';
import { BANK_EDGE, TRACK_STEP, trackPoint, type Track } from '../src/core/track';
import { loadTrack, TRACKS } from '../src/core/tracks';
import { LAYER, layerMask } from '../src/core/stages';
import { PUDDLE_TILE, WetnessField } from '../src/core/wetness';

describe('Rng', () => {
  it('repeats for a seed, and forks do not depend on use', () => {
    const a = new Rng(7);
    const b = new Rng(7);
    b.next();
    expect(a.fork('x', 3).next()).toBe(b.fork('x', 3).next());
    expect(a.fork('x', 3).next()).not.toBe(a.fork('x', 4).next());
  });
});

describe('FixedClock', () => {
  it('takes the same number of steps at any frame rate', () => {
    let steps = 0;
    const clock = new FixedClock(() => steps++);
    clock.stepTo(12);
    expect(steps).toBe(1440);
    clock.advance(SIM_DT * 2.5);
    expect(steps).toBe(1442);
    expect(clock.alpha).toBeCloseTo(0.5);
    expect(() => clock.stepTo(1)).toThrow();
  });
});

describe('RoadSpace', () => {
  it('keeps the player near the origin and positions continuous', () => {
    const space = new RoadSpace(loadTrack('proving'));
    const s = 1_000_000.25;
    const before = space.toZ(s);
    const dz = space.recentre(s);
    expect(space.toZ(s)).toBeCloseTo(before + dz, 6);
    expect(Math.abs(space.toZ(s))).toBeLessThanOrEqual(ORIGIN_STEP);
    expect(space.recentre(s + 1)).toBe(0);
  });

  it('draws the player where it is, and the rest where the track says', () => {
    const track = loadTrack('proving');
    const space = new RoadSpace(track);
    for (const s of [3, 271.3, 900, track.length + 280]) {
      space.recentre(s);
      space.follow(s);
      const car = { x: 2, y: 1, z: space.toZ(s) };
      expect(space.place(car)).toBeCloseTo(0, 5);
      expect(car.x).toBeCloseTo(2, 3);
      expect(car.z).toBeCloseTo(space.toZ(s), 3);
      const here = track.sample(s);
      const there = track.sample(s + 75.5);
      const point = { x: 0, y: 0, z: space.toZ(s + 75.5) };
      space.place(point);
      const metres = Math.hypot(there.x - here.x, there.z - here.z);
      // Compared as distances: the laps of a circuit share their coordinates.
      expect(Math.hypot(point.x, point.z - space.toZ(s))).toBeCloseTo(metres, 2);
    }
  });

  it.each(Object.keys(TRACKS))('writes for %s the same curve as asking the track sample by sample', (id) => {
    const track = loadTrack(id);
    const space = new RoadSpace(track);
    const { length } = track;
    // The grid, both ends, lap seams, several laps either way and far past a route's finish.
    const places = [
      -3 * length - 7.3, -5000, -192.5, -72, -8, -0.001, 0, 1.999, 2, 191, 192, 193.7, length / 3,
      length - 2400.5, length - 2, length - 0.001, length, length + 0.3, length + 5000, 3.6 * length, 1_000_000.25,
    ];
    for (const s of places) {
      space.recentre(s);
      space.follow(s);
      const expected = curve(track, s, space.toZ(s));
      // As bits, so that not even the sign of a zero differs.
      const differs = new Uint32Array(space.path.buffer).findIndex((bits, i) => bits !== new Uint32Array(expected.buffer)[i]);
      expect(differs, `at ${s}`).toBe(-1);
    }
  });

  it('shifts by whole chunks and texture tiles', () => {
    expect(ORIGIN_STEP % CHUNK_LENGTH).toBe(0);
    expect(ORIGIN_STEP % PUDDLE_TILE).toBe(0);
  });
});

/** The curve the long way round, as RoadSpace.path holds it. */
function curve(track: Track, playerS: number, pivotZ: number): Float32Array {
  const path = new Float32Array(PATH_SAMPLES * 8);
  const here = track.sample(playerS);
  const sin = Math.sin(here.heading);
  const cos = Math.cos(here.heading);
  const first = Math.floor(playerS / TRACK_STEP) - 96;
  const p = trackPoint();
  for (let i = 0; i < PATH_SAMPLES; i++) {
    track.stored(first + i, p);
    const dx = p.x - here.x;
    const dz = p.z - here.z;
    const half = track.halfWidth((first + i) * TRACK_STEP) + BANK_EDGE;
    path.set([dx * cos + dz * sin, pivotZ - dx * sin + dz * cos, p.heading - here.heading, p.curvature], i * 4);
    path.set([p.height - here.height, p.grade, p.bank, half], (PATH_SAMPLES + i) * 4);
  }
  return path;
}

describe('stages', () => {
  it('never reflects the ground and swaps flat for detail geometry', () => {
    const has = (mask: number, layer: number) => (mask & (1 << layer)) !== 0;
    expect(has(layerMask(6, 'mirror'), LAYER.GROUND)).toBe(false);
    expect(has(layerMask(0, 'main'), LAYER.FLAT)).toBe(true);
    expect(has(layerMask(0, 'main'), LAYER.DETAIL)).toBe(false);
    expect(has(layerMask(1, 'main'), LAYER.FLAT)).toBe(false);
    expect(has(layerMask(1, 'main'), LAYER.STAGE1)).toBe(true);
    expect(has(layerMask(2, 'main'), LAYER.STAGE1)).toBe(false);
    expect(has(layerMask(4, 'main'), LAYER.FX)).toBe(false);
    expect(has(layerMask(5, 'main'), LAYER.FX)).toBe(true);
  });
});

describe('parseParams', () => {
  it('has defaults and clamps', () => {
    expect(parseParams('')).toMatchObject({ seed: 1, stage: 6, t: null, hud: 'full', autodrive: false, quality: 'high' });
    expect(parseParams('?stage=99&t=12&hud=0&wipe=2&quality=nope')).toMatchObject({
      stage: 6, t: 12, hud: 'off', wipe: 1, wipeFrom: 5, quality: 'high',
    });
  });

  it('shows only the final look in production', () => {
    expect(parseParams('?stage=2&wipe=0.5', false)).toMatchObject({ stage: 6, wipe: null });
  });
});

describe('WetnessField', () => {
  it('tiles and has both dry and wet areas', () => {
    const field = new WetnessField(new Rng(1));
    expect(field.puddleAt(3, 10)).toBe(field.puddleAt(3 + PUDDLE_TILE, 10 + PUDDLE_TILE));
    const share = field.data.filter((v) => v > 128).length / field.data.length;
    expect(share).toBeGreaterThan(0.1);
    expect(share).toBeLessThan(0.9);
  });
});
