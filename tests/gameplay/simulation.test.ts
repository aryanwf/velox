import { describe, expect, it } from 'vitest';
import { ROAD, SIM_DT } from '../src/core/config';
import { EventBus } from '../src/core/events';
import { neutral } from '../src/game/controls';
import { Simulation } from '../src/game/simulation';

function run(seed: number, seconds: number): Simulation {
  const sim = new Simulation(seed, new EventBus());
  sim.mode = 'playing';
  const idle = neutral();
  for (let i = 0; i < seconds / SIM_DT; i++) sim.step(SIM_DT, idle, true);
  return sim;
}

const snapshot = (sim: Simulation) => JSON.stringify([sim.player, sim.traffic, sim.score]);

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
