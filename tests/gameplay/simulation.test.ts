import { describe, expect, it } from 'vitest';
import { ROAD, SIM_DT } from '../../src/core/config';
import { EventBus } from '../../src/core/events';
import { HERO_SPEC } from '../../src/core/vehicleSpecs';
import { neutral, type Controls } from '../../src/game/controls';
import { BARRIER } from '../../src/game/dynamics';
import { Simulation } from '../../src/game/simulation';
import { TUNING, TUNING_DEFAULTS } from '../../src/game/tuning';

/** An empty road, or one car on it, with a trace of what the player did. */
function track(speed: number, car?: { type: number; s: number; x: number; speed: number }) {
  const bus = new EventBus();
  const sim = new Simulation(1, bus);
  sim.mode = 'playing';
  sim.traffic.length = 0;
  if (car) {
    const lane = ROAD.lanes.indexOf(car.x);
    sim.traffic.push({ ...sim.player, id: 0, variant: 0, lane, prevS: car.s, prevX: car.x, ...car });
  }
  sim.player.speed = speed;
  const events = { crashes: 0, nearMisses: 0 };
  bus.on('game:crash', () => events.crashes++);
  bus.on('game:nearMiss', () => events.nearMisses++);
  const max = { slip: 0, yaw: 0, x: 0, roll: 0 };
  const drive = (seconds: number, input: Partial<Controls>) => {
    const controls = { ...neutral(), ...input };
    for (let i = 0; i < Math.round(seconds / SIM_DT); i++) {
      sim.step(SIM_DT, controls, false);
      const p = sim.player;
      max.slip = Math.max(max.slip, Math.abs(p.slip));
      max.yaw = Math.max(max.yaw, Math.abs(p.yaw));
      max.x = Math.max(max.x, Math.abs(p.x));
      max.roll = Math.max(max.roll, Math.abs(p.roll));
      if (!Number.isFinite(p.s + p.x + p.yaw + p.speed + p.roll + p.pitch + p.bob)) throw new Error(`not finite at ${sim.time}`);
    }
    return sim.player;
  };
  return { sim, drive, max, events };
}

describe('Vehicle dynamics', () => {
  it('has a sensible top speed, boost and braking distance', () => {
    const { sim, drive } = track(0);
    drive(4, { throttle: 1 });
    const at4 = sim.player.speed;
    expect(at4).toBeGreaterThan(22);
    const top = drive(26, { throttle: 1 }).speed;
    expect(top).toBeGreaterThan(58);
    expect(top).toBeLessThan(70);
    expect(drive(3.5, { throttle: 1, boost: true }).speed).toBeGreaterThan(top + 6);

    const from = track(56);
    let metres = 0;
    while (from.sim.player.speed > 0.5 && metres < 400) {
      from.drive(SIM_DT, { brake: 1 });
      metres = from.sim.player.s;
    }
    expect(metres).toBeGreaterThan(60);
    expect(metres).toBeLessThan(150);
  });

  it.each([0.1, 0.25, 0.5])('a %s s tap is one clean lane change', (tap) => {
    const { sim, drive, max } = track(56);
    drive(tap, { throttle: 1, steer: 1 });
    drive(2, { throttle: 1 });
    expect(sim.player.x).toBeCloseTo(4, 0);
    expect(max.x).toBeLessThan(4.8);
    expect(Math.abs(sim.dynamics.vx)).toBeLessThan(0.5);
    expect(Math.abs(sim.player.yaw)).toBeLessThan(0.03);
    expect(max.roll).toBeGreaterThan(0.03);
  });

  it('slides with the handbrake and recovers', () => {
    const { sim, drive, max } = track(40);
    sim.player.x = -4;
    drive(0.6, { throttle: 1, steer: 1, handbrake: true });
    expect(max.slip).toBeGreaterThan(0.2);
    drive(2.5, { throttle: 1 });
    expect(Math.abs(sim.player.slip)).toBeLessThan(0.05);
    expect(Math.abs(sim.player.yaw)).toBeLessThan(0.1);
  });

  it('stays between the barriers at top speed with full steering and boost', () => {
    const { drive, max } = track(80);
    for (let i = 0; i < 12; i++) drive(1, { throttle: 1, boost: true, steer: i % 2 ? 1 : -1, handbrake: i % 3 === 0 });
    expect(max.x).toBeLessThan(BARRIER);
  });
});

describe('Contact with traffic', () => {
  it('never passes through a truck at top speed, and momentum is shared', () => {
    const { sim, drive, events } = track(82, { type: 2, s: 30, x: 0, speed: 25 });
    drive(1.2, { throttle: 1, boost: true });
    expect(events.crashes).toBeGreaterThan(0);
    expect(sim.player.s).toBeLessThan(sim.traffic[0]!.s);
    expect(sim.player.speed).toBeLessThan(45);
    expect(sim.traffic[0]!.speed).toBeGreaterThan(29);
  });

  it('counts a close pass as a near miss', () => {
    const { sim, drive, events } = track(56, { type: 0, s: 40, x: 0, speed: 30 });
    sim.player.x = 2.5;
    TUNING.laneAssist = 0;
    drive(3, { throttle: 1 });
    TUNING.laneAssist = TUNING_DEFAULTS.laneAssist;
    expect(events).toEqual({ crashes: 0, nearMisses: 1 });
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
