import { describe, expect, it } from 'vitest';
import { CHUNK_LENGTH, ORIGIN_STEP, SIM_DT } from '../src/core/config';
import { FixedClock } from '../src/core/loop';
import { parseParams } from '../src/core/params';
import { Rng } from '../src/core/rng';
import { RoadSpace } from '../src/core/space';
import { loadTrack } from '../src/core/tracks';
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

  it('leans and lifts what stands beside the road as the road does', () => {
    const track = loadTrack('whitepine');
    const space = new RoadSpace(track);
    const banked = track.corners.find((c) => c.angle > 0)!.apex;
    const player = banked - 100;
    space.follow(player);
    expect(Math.abs(track.banking(banked))).toBeGreaterThan(0.01);
    for (const s of [player, banked, banked + 80]) {
      const point = { x: 4, y: 0, z: space.toZ(s) };
      space.place(point);
      expect(point.y).toBeCloseTo(track.height(s, 4) - track.height(player, 0), 1);
    }
  });

  it('shifts by whole chunks and texture tiles', () => {
    expect(ORIGIN_STEP % CHUNK_LENGTH).toBe(0);
    expect(ORIGIN_STEP % PUDDLE_TILE).toBe(0);
  });
});

describe('the mirror', () => {
  it('never shows the ground', () => {
    expect(layerMask(6, 'mirror') & (1 << LAYER.GROUND)).toBe(0);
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
