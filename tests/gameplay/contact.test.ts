import { describe, expect, it } from 'vitest';
import type { Relative } from '../../src/core/track';
import { loadTrack } from '../../src/core/tracks';
import { SIM_DT } from '../../src/core/config';
import { EventBus } from '../../src/core/events';
import { PLAYER_SPECS, TRAFFIC_SPECS } from '../../src/core/vehicleSpecs';
import { CARS, PATROL_CAR } from '../../src/game/car/cars';
import { neutral } from '../../src/game/controls';
import { pursuit } from '../../src/game/modes/pursuit';
import { Simulation } from '../../src/game/simulation';
import { TrackSurface } from '../../src/game/surface';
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

describe('size of each car', () => {
  const police = TRAFFIC_SPECS.find((v) => v.name === 'police')!;
  const all = [...CARS.map(({ model, spec }) => [spec.name, spec, PLAYER_SPECS[model]] as const), [PATROL_CAR.name, PATROL_CAR, police] as const];

  it.each(all)('bumpers meet where they are drawn: %s', (_, spec, drawn) => {
    const sim = new Simulation(1, new EventBus());
    sim.reset(1, { s: 0, x: 0, speed: 0, traffic: 0 });
    const { car } = sim.addRival({ name: '', kind: 'racer', style: { pace: 0, caution: 1, skill: 0.5 }, spec }, 0, 0, 0).racer;
    const meet = drawn.length / 2 + PLAYER_SPECS.h7.length / 2;
    const beside = drawn.width / 2 + PLAYER_SPECS.h7.width / 2;
    const touches = (s: number, x: number) => {
      Object.assign(sim.dynamics, { s: 0, x: 0, yaw: 0 });
      Object.assign(car, { s, x, yaw: 0 });
      return collide(sim.dynamics, car) !== null;
    };
    expect(touches(meet + 0.02, 0)).toBe(false);
    expect(touches(meet - 0.02, 0)).toBe(true);
    expect(touches(0, beside + 0.02)).toBe(false);
    expect(touches(0, beside - 0.02)).toBe(true);
    expect(car.mass).toBe(drawn.mass);
  });

  it('puts the police in their own car', () => {
    const track = loadTrack('boulevard');
    const sim = new Simulation(1, new EventBus(), new TrackSurface(track, () => 0));
    const rules = pursuit();
    rules.start(sim, { track, seed: 1, level: 0.5 });
    sim.mode = 'playing';
    while (sim.field.length === 0 && sim.time < 20) {
      sim.step(SIM_DT, neutral(), true);
      rules.step(sim, SIM_DT);
    }
    expect(sim.field[0]!.racer.car.halfLength).toBeCloseTo(2.55);
  });
});