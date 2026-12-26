import { describe, expect, it } from 'vitest';
import { ROAD, SIM_DT } from '../../src/core/config';
import { EventBus } from '../../src/core/events';
import { HERO_SPEC, TRAFFIC_SPECS } from '../../src/core/vehicleSpecs';
import { neutral } from '../../src/game/controls';
import { Simulation } from '../../src/game/simulation';

function run(seed: number, seconds: number): Simulation {
  const sim = new Simulation(seed, new EventBus());
  sim.mode = 'playing';
  const idle = neutral();
  for (let i = 0; i < seconds / SIM_DT; i++) sim.step(SIM_DT, idle, true);
  return sim;
}

/** One car near the player, the rest far away. */
function encounter(type: number, car: { s: number; x: number }, player: { x: number; speed: number }) {
  const bus = new EventBus();
  const sim = new Simulation(1, bus);
  sim.mode = 'playing';
  sim.traffic.forEach((c, i) => Object.assign(c, { s: 5000 + i * 100, prevS: 5000 + i * 100 }));
  const lane = ROAD.lanes.indexOf(car.x);
  Object.assign(sim.traffic[0]!, { type, lane, s: car.s, prevS: car.s, x: car.x, prevX: car.x, speed: 32 });
  Object.assign(sim.player, { x: player.x, prevX: player.x, speed: player.speed });
  const events = { crashes: 0, nearMisses: 0 };
  bus.on('game:crash', () => events.crashes++);
  bus.on('game:nearMiss', () => events.nearMisses++);
  const drive = (seconds: number, steer: number) => {
    let furthestBack = 0;
    for (let i = 0; i < seconds / SIM_DT; i++) {
      sim.step(SIM_DT, { ...neutral(), throttle: 1, steer }, false);
      furthestBack = Math.min(furthestBack, sim.player.s - sim.player.prevS);
    }
    return furthestBack;
  };
  return { sim, events, drive };
}

const snapshot = (sim: Simulation) => JSON.stringify([sim.player, sim.traffic, sim.score]);

describe('Contact with traffic', () => {
  const types = TRAFFIC_SPECS.map((spec, type) => ({ name: spec.name, type, width: spec.width }));

  it.each(types)('a rear-end hit on a $name costs speed and stays behind it', ({ type }) => {
    const { sim, events, drive } = encounter(type, { s: 40, x: 0 }, { x: 0, speed: 56 });
    drive(1.7, 0);
    expect(events.crashes).toBe(1);
    expect(sim.player.speed).toBeLessThan(40);
    expect(sim.player.s).toBeLessThan(sim.traffic[0]!.s);
  });

  it.each(types)('a side-swipe on a $name never moves the player backwards', ({ type }) => {
    for (const ds of [-2, 0.5, 2, 3.5]) {
      const { events, drive } = encounter(type, { s: ds, x: 0 }, { x: -4, speed: 40 });
      expect(drive(2, 1), `car ${ds} m ahead`).toBeGreaterThanOrEqual(0);
      expect(events.crashes).toBeGreaterThan(0);
    }
  });

  it.each(types)('passing a $name closely is a near miss, not a crash', ({ type, width }) => {
    const { events, drive } = encounter(type, { s: 40, x: 0 }, { x: (width + HERO_SPEC.width) / 2 + 0.5, speed: 56 });
    drive(4, 0);
    expect(events).toEqual({ crashes: 0, nearMisses: 1 });
  });
});

describe('Simulation', () => {
  it('keeps traffic in view and autodrive weaving through it', () => {
    for (const seed of [1, 2, 3]) {
      const sim = new Simulation(seed, new EventBus());
      sim.mode = 'playing';
      const idle = neutral();
      let seconds = 0;
      let visible = 0;
      let slow = 0;
      const lanes = new Set<number>();
      for (let i = 1; i <= 90 / SIM_DT; i++) {
        sim.step(SIM_DT, idle, true);
        if (i % Math.round(1 / SIM_DT) !== 0) continue;
        seconds++;
        const near = sim.traffic.filter((c) => c.s - sim.player.s > 8 && c.s - sim.player.s < 120).length;
        if (near >= 2) visible++;
        if (sim.player.speed < 35) slow++;
        lanes.add(Math.round(sim.player.x / ROAD.laneWidth));
      }
      expect(visible / seconds, `seed ${seed}: share of frames with 2+ cars within 120 m`).toBeGreaterThan(0.7);
      expect(slow / seconds, `seed ${seed}: share of time under 126 km/h`).toBeLessThan(0.1);
      expect(lanes.size).toBe(3);
    }
  });

  it('is deterministic per seed, also after a reset', () => {
    const a = run(1, 20);
    expect(snapshot(a)).toBe(snapshot(run(1, 20)));
    expect(snapshot(a)).not.toBe(snapshot(run(2, 20)));
    const fresh = snapshot(new Simulation(1, new EventBus()));
    a.reset(1);
    expect(snapshot(a)).toBe(fresh);
  });

  it('autodrive keeps moving, on the road, with traffic ahead', () => {
    for (const seed of [1, 2, 3]) {
      const sim = run(seed, 60);
      expect(sim.player.s).toBeGreaterThan(60 * 35);
      expect(Math.abs(sim.player.x)).toBeLessThan(ROAD.halfWidth);
      expect(sim.traffic.some((c) => c.s > sim.player.s && c.s < sim.player.s + 300)).toBe(true);
      expect(sim.crashes).toBeLessThanOrEqual(2);
    }
  });
});
