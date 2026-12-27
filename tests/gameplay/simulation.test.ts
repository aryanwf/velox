import { describe, expect, it } from 'vitest';
import { ROAD, SIM_DT } from '../../src/core/config';
import { EventBus } from '../../src/core/events';
import { HERO_SPEC } from '../../src/core/vehicleSpecs';
import { neutral, type Controls } from '../../src/game/controls';
import { BARRIER, collide } from '../../src/game/contact';
import { Simulation } from '../../src/game/simulation';

/** An empty road, or one car on it, with a trace of what the player did. */
function track(speed: number, car?: { type: number; s: number; x: number; speed: number }) {
  const bus = new EventBus();
  const sim = new Simulation(1, bus);
  sim.mode = 'playing';
  sim.traffic.length = 0;
  if (car) {
    const other = sim.street.add(0);
    Object.assign(other, { type: car.type, lane: ROAD.lanes.indexOf(car.x) });
    other.place(car.s, car.x, car.speed);
  }
  sim.player.speed = speed;
  sim.dynamics.reset();
  const events = { crashes: 0, nearMisses: 0 };
  bus.on('game:crash', () => events.crashes++);
  bus.on('game:nearMiss', () => events.nearMisses++);
  const max = { x: 0 };
  const drive = (seconds: number, input: Partial<Controls>) => {
    const controls = { ...neutral(), ...input };
    for (let i = 0; i < Math.round(seconds / SIM_DT); i++) {
      sim.step(SIM_DT, controls, false);
      const p = sim.player;
      max.x = Math.max(max.x, Math.abs(p.x));
      if (!Number.isFinite(p.s + p.x + p.yaw + p.speed + p.roll + p.pitch + p.bob)) throw new Error(`not finite at ${sim.time}`);
    }
    return sim.player;
  };
  return { sim, drive, max, events };
}

describe('Driving with keys', () => {
  it.each([42, 56])('at %s m/s a short press moves the car within its lane and a longer one into the next', (speed) => {
    const press = (seconds: number) => {
      const { sim, drive } = track(speed);
      drive(seconds, { throttle: 0.5, steer: 1 });
      drive(2.5, { throttle: 0.5 });
      expect(Math.abs(sim.dynamics.vx)).toBeLessThan(0.3);
      expect(Math.abs(sim.player.yaw)).toBeLessThan(0.02);
      return sim.player.x;
    };
    expect(press(0.2)).toBeLessThan(1);
    const long = press(0.8);
    expect(long).toBeGreaterThan(2.5);
    expect(long).toBeLessThan(6.5);
  });

  it('stays between the barriers at top speed whatever the keys do', () => {
    const { drive, max } = track(82);
    for (let i = 0; i < 12; i++) drive(1, { throttle: 1, steer: i % 2 ? 1 : -1, handbrake: i % 3 === 0 });
    expect(max.x).toBeLessThan(BARRIER);
  });
});

describe('Contact with traffic', () => {
  it('never passes through a truck at top speed, and momentum is shared', () => {
    const { sim, drive, events } = track(82, { type: 2, s: 30, x: 0, speed: 25 });
    drive(1.2, { throttle: 1 });
    expect(events.crashes).toBeGreaterThan(0);
    expect(sim.player.s).toBeLessThan(sim.traffic[0]!.s);
    expect(sim.player.speed).toBeLessThan(45);
    expect(sim.traffic[0]!.speed).toBeGreaterThan(29);
  });

  it('counts a close pass as a near miss', () => {
    const { sim, drive, events } = track(56, { type: 0, s: 40, x: 0, speed: 30 });
    sim.player.x = 2.5;
    drive(3, { throttle: 1 });
    expect(events).toEqual({ crashes: 0, nearMisses: 1 });
  });
});

describe('Collisions', () => {
  const energy = (sim: Simulation) =>
    [sim.dynamics, ...sim.traffic].reduce((sum, b) => sum + 0.5 * b.mass * (b.speed ** 2 + b.vx ** 2) + 0.5 * b.inertia * b.yawRate ** 2, 0);
  const momentum = (sim: Simulation) => [sim.dynamics, ...sim.traffic].reduce((sum, b) => sum + b.mass * b.speed, 0);

  it('keeps momentum, never gains energy, and an off-centre hit turns the car around', () => {
    const { sim } = track(60, { type: 0, s: 4, x: 0, speed: 25 });
    sim.player.x = 1.3;
    const before = { energy: energy(sim), momentum: momentum(sim) };
    collide(sim.dynamics, sim.traffic[0]!);
    expect(momentum(sim)).toBeCloseTo(before.momentum, 3);
    expect(energy(sim)).toBeLessThan(before.energy);
    expect(Math.abs(sim.traffic[0]!.yawRate)).toBeGreaterThan(0.5);
  });

  it('a hard hit wrecks a coupe, a brush does not, and the player gets away afterwards', () => {
    const hard = track(75, { type: 0, s: 20, x: 0, speed: 25 });
    hard.drive(1, { throttle: 1 });
    expect(hard.sim.traffic[0]!.wrecked).toBe(true);
    hard.drive(6, { throttle: 1 });
    expect(hard.sim.player.speed).toBeGreaterThan(25);
    expect(hard.sim.player.damage).toBeGreaterThan(0);

    const soft = track(30, { type: 0, s: 12, x: 0, speed: 26 });
    soft.drive(5, { throttle: 0.4 });
    expect(soft.sim.traffic[0]!.wrecked).toBe(false);
  });
});

describe('Traffic', () => {
  it('keeps its distance, changes lanes and stays around a stopped player', () => {
    const sim = new Simulation(1, new EventBus());
    sim.mode = 'playing';
    sim.player.speed = 0;
    const lanes = new Map(sim.traffic.map((c) => [c.id, c.lane]));
    let changes = 0;
    for (let i = 0; i < 20 / SIM_DT; i++) {
      sim.step(SIM_DT, neutral(), false);
      for (const c of sim.traffic) {
        if (c.lane !== lanes.get(c.id)) changes++;
        lanes.set(c.id, c.lane);
      }
    }
    expect(changes).toBeGreaterThan(1);
    expect(sim.traffic.every((c) => Math.abs(c.s - sim.player.s) < 520)).toBe(true);
    expect(sim.traffic.filter((c) => c.wrecked).length).toBeLessThan(3);
  });
});

describe('Simulation', () => {
  it('is deterministic, also after a reset, and autodrive keeps moving', () => {
    const run = (sim: Simulation) => {
      sim.mode = 'playing';
      for (let i = 0; i < 20 / SIM_DT; i++) sim.step(SIM_DT, neutral(), true);
      return JSON.stringify([sim.player, sim.traffic, sim.camera, sim.score]);
    };
    const sim = new Simulation(1, new EventBus());
    const first = run(sim);
    expect(sim.player.s).toBeGreaterThan(20 * 35);
    expect(Math.abs(sim.player.x)).toBeLessThan(ROAD.halfWidth - HERO_SPEC.width / 2 + 0.5);
    sim.reset(1);
    expect(run(sim)).toBe(first);
  });
});
