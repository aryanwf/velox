import { describe, expect, it } from 'vitest';
import type { Relative } from '../../src/core/track';
import { loadTrack } from '../../src/core/tracks';
import { collide, collideOn, type Body } from '../../src/game/contact';

const car = (s: number, x: number, speed = 20, yaw = 0): Body => ({ s, x, yaw, speed, vx: 0, yawRate: 0, mass: 1400, inertia: 2400, halfLength: 2.3, halfWidth: 1 });

describe('contact in bends', () => {
  const track = loadTrack('copperyard');
  // The tightest right-hand corner.
  const corner = track.corners.filter((c) => c.angle > 0).reduce((a, b) => (b.radius < a.radius ? b : a));
  const at = corner.apex;
  const seen: Relative = { ahead: 0, right: 0, turn: 0 };
  /** Distance along the centre line that puts two cars this many metres apart, on the same offset. */
  const apart = (x: number, metres: number) => {
    let ds = 0;
    while (Math.hypot(track.relative({ s: at, x }, { s: at + ds, x }, seen).ahead, seen.right) < metres) ds += 0.01;
    return ds;
  };

  it('knows how far apart two places really are', () => {
    // On the inside a metre of centre line is shorter, on the outside longer.
    expect(apart(4, 4)).toBeGreaterThan(4.8);
    expect(apart(-4, 4)).toBeLessThan(3.5);
    const { ahead, right, turn } = track.relative({ s: 5, x: 1 }, { s: 5 + 2 * track.length, x: 3 }, seen);
    expect(ahead).toBeCloseTo(0, 2);
    expect(right).toBeCloseTo(2, 2);
    expect(turn).toBeCloseTo(0, 5);
  });

  it('touches bumper to bumper at the same true distance on both sides of the road', () => {
    for (const x of [4, 0, -4]) {
      expect(collideOn(track, car(at, x), car(at + apart(x, 4.9), x)), `x ${x}, clear`).toBeNull();
      expect(collideOn(track, car(at, x, 25), car(at + apart(x, 4.3), x, 15)), `x ${x}, touching`).not.toBeNull();
    }
    // What the centre line alone made of it: a hit missed on the inside.
    expect(collide(car(at, 4, 25), car(at + apart(4, 4.3), 4, 15))).toBeNull();
  });

  it('keeps momentum and pushes the cars apart', () => {
    const a = car(at, 3, 25);
    const b = car(at + apart(3, 4.3), 3, 15);
    const total = () => {
      const { turn } = track.relative({ s: at, x: 0 }, a, seen);
      const second = track.relative({ s: at, x: 0 }, b, seen).turn;
      const along = (c: Body, t: number) => c.speed * Math.cos(t) - c.vx * Math.sin(t);
      const across = (c: Body, t: number) => c.speed * Math.sin(t) + c.vx * Math.cos(t);
      return [along(a, turn) + along(b, second), across(a, turn) + across(b, second)] as const;
    };
    const gap = () => Math.hypot(track.relative(a, b, seen).ahead, seen.right);
    const before = total();
    const distance = gap();
    const hit = collideOn(track, a, b)!;
    const after = total();
    expect(hit.impact).toBeGreaterThan(7);
    expect(a.speed).toBeLessThan(25);
    expect(b.speed).toBeGreaterThan(15);
    expect(gap()).toBeGreaterThan(distance);
    // The cars also move a little along the bend while they separate, which turns their frames by a hair.
    expect(after[0]).toBeCloseTo(before[0], 0);
    expect(after[1]).toBeCloseTo(before[1], 0);
  });

  it('works across laps and matches the plain version on a straight', () => {
    expect(collideOn(track, car(10, 0, 25), car(10 + track.length + 4.2, 0, 15))).not.toBeNull();
    const boulevard = loadTrack('boulevard');
    const [a, b, c, d] = [car(60, 0, 30, 0.1), car(64, 0.6, 20), car(60, 0, 30, 0.1), car(64, 0.6, 20)];
    const near = collideOn(boulevard, a, b)!;
    const plain = collide(c, d)!;
    expect(near.impact).toBeCloseTo(plain.impact, 6);
    for (const [one, two] of [[a, c], [b, d]] as const) for (const key of ['s', 'x', 'speed', 'vx', 'yawRate'] as const) expect(one[key]).toBeCloseTo(two[key], 6);
  });
});
