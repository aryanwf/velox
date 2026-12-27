import { describe, expect, it } from 'vitest';
import { SIM_DT } from '../../src/core/config';
import { EventBus } from '../../src/core/events';
import { roadCondition } from '../../src/core/roadCondition';
import type { Weather } from '../../src/core/settings';
import { loadTrack } from '../../src/core/tracks';
import { neutral } from '../../src/game/controls';
import { H7 } from '../../src/game/car/cars';
import { GROUND } from '../../src/game/car/ground';
import { Tyre, WORKING_HEAT } from '../../src/game/car/tyre';
import { Simulation } from '../../src/game/simulation';
import { TrackSurface } from '../../src/game/surface';

/** Ordinary driving. Returns the share of a lap after which all four tyres are warm, or null, and the hottest one at the end. */
function warmUp(trackId: string, weather: Weather, laps: number) {
  const track = loadTrack(trackId);
  const road = new TrackSurface(track, () => 0.3);
  road.condition = roadCondition(track.map, weather);
  const sim = new Simulation(1, new EventBus(), road);
  sim.reset(1, { s: 20, speed: 10, traffic: 0 });
  sim.mode = 'playing';
  let warm: number | null = null;
  while (sim.player.s < track.length * laps && sim.time < 260) {
    sim.step(SIM_DT, neutral(), true);
    const { tyres, compound } = sim.dynamics;
    if (warm === null && tyres.every((t) => t.temperature >= WORKING_HEAT[compound][0])) warm = sim.player.s / track.length;
  }
  return { warm, hottest: Math.max(...sim.dynamics.tyres.map((t) => t.temperature)) };
}

describe('Tyre temperature', () => {
  it('reaches the working range within the first lap in the dry, later in rain, and stays below the top of it', () => {
    const dry = warmUp('lantern-mile', 'clear', 2.5);
    const wet = warmUp('lantern-mile', 'rain', 2.5);
    expect(dry.warm).toBeGreaterThan(0.1);
    expect(dry.warm).toBeLessThan(0.75);
    expect(wet.warm ?? 9).toBeGreaterThan(dry.warm!);
    expect(dry.hottest).toBeLessThan(WORKING_HEAT.street[1]);
  }, 60_000);

  it('is no matter on snow', () => {
    expect(warmUp('whitepine', 'clear', 0.2).warm).toBeLessThan(0.02);
  });
});

describe('Tyre under load', () => {
  it('still works against its slip when a hard landing puts many times the usual weight on it', () => {
    const tyre = new Tyre();
    // Sliding to the right with the tread 2 m/s slower than the road.
    for (let i = 0; i < 100; i++) tyre.update(SIM_DT, H7.tyres, 40, 4, 38, 60_000, 3000, 1.2, GROUND.asphalt);
    expect(tyre.forward).toBeLessThan(0);
    expect(tyre.right).toBeLessThan(0);
    expect(tyre.limit).toBeGreaterThan(0);
  });
});
