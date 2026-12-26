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
