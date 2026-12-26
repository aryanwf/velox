import { describe, expect, it } from 'vitest';
import { LAP_CAR, racingLine } from '../src/core/racingLine';
import { loadTrack } from '../src/core/tracks';

describe('racing line', () => {
  const track = loadTrack('copperyard');
  const line = racingLine(track);

  it('stays on the road and touches the inside of every tight corner', () => {
    for (let s = 0; s < track.length; s += 2) {
      expect(line.offset(s)).toBeGreaterThanOrEqual(track.edge(s, -1) + LAP_CAR.clearance - 0.01);
      expect(line.offset(s)).toBeLessThanOrEqual(track.edge(s, 1) - LAP_CAR.clearance + 0.01);
    }
    for (const c of track.corners.filter((k) => Math.abs(k.angle) > 1.2)) {
      const inside = Math.sign(c.angle);
      let closest = -Infinity;
      for (let s = c.from; s <= c.to; s += 2) closest = Math.max(closest, line.offset(s) * inside);
      expect(closest).toBeGreaterThan(4.5);
      // Wider than the bend itself: that is the point of the line.
      expect(1 / Math.abs(line.curvature(c.apex))).toBeGreaterThan(c.radius * 1.3);
    }
  });

  it('never asks for more grip or braking than the car has', () => {
    for (let s = 0; s < track.length; s += 4) {
      const v = line.speed(s);
      const grip = LAP_CAR.grip * 9.81 * (1 + LAP_CAR.downforce * v * v);
      expect(v * v * Math.abs(line.curvature(s))).toBeLessThan(grip * 1.01);
      const next = line.speed(s + 4);
      const metres = 4 * (1 - line.offset(s) * track.curvature(s));
      expect((v * v - next * next) / (2 * metres)).toBeLessThan(LAP_CAR.brakes * 1.15);
    }
  });

  it('repeats every lap, and is faster in a better car', () => {
    expect(line.speed(track.length * 3 + 100)).toBeCloseTo(line.speed(100), 3);
    const better = line.for({ ...LAP_CAR, grip: 1.2, power: 350 });
    expect(better.offsets).toBe(line.offsets);
    expect(better.time).toBeLessThan(line.time - 4);
  });

  it('calls for the brakes before a corner and not on its way out', () => {
    const corner = track.corners.reduce((a, b) => (b.from - 140 > 0 && line.speed(b.from - 90) > line.speed(a.from - 90) ? b : a));
    expect(line.braking(corner.from - 15, 45)).toBeGreaterThan(0.5);
    expect(line.braking(corner.to, 5)).toBe(0);
  });
});
