import { expect, it } from 'vitest';
import { SIM_DT } from '../../src/core/config';
import { EventBus } from '../../src/core/events';
import { Rng } from '../../src/core/rng';
import { loadTrack } from '../../src/core/tracks';
import { neutral } from '../../src/game/controls';
import { Simulation } from '../../src/game/simulation';
import { TrackSurface } from '../../src/game/surface';
import { SnowField } from '../../src/world/snow/field';

/** Values found by trying, over several seeds. Before them the car swung from side to side until it hit the edge. */
it('drives the whole snow stage on its own without a crash', () => {
  const track = loadTrack('whitepine');
  track.relief = new SnowField(track, new Rng(1).fork('snow-field')).relief;
  const sim = new Simulation(1, new EventBus(), new TrackSurface(track, () => 0));
  sim.mode = 'playing';
  let off = 0;
  while (sim.player.s < track.length - 20 && sim.time < 300) {
    sim.step(SIM_DT, neutral(), true);
    if (Math.abs(sim.player.x) > track.halfWidth(sim.player.s)) off += SIM_DT;
  }
  track.relief = null;
  expect(sim.crashes).toBe(0);
  expect(sim.time).toBeLessThan(250);
  expect(off).toBeLessThan(20);
}, 60_000);
