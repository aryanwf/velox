import { speedCameras } from '../../core/speedCameras';
import type { Rules } from './rules';

/** Metres from the start line, on tracks without cameras of their own. */
const SPREAD = [1800, 3400, 5000, 6600, 8200];

/** As fast as possible past five speed cameras, spread over the route. */
export function speedTrap(): Rules {
  let speeds: number[] = [];
  let cameras: readonly number[] = SPREAD;
  const next = () => cameras[Math.min(speeds.length, cameras.length - 1)]!;
  const mean = () => (speeds.length ? speeds.reduce((a, b) => a + b, 0) / speeds.length : 0);

  return {
    best: { label: 'Best average', unit: 'speed', better: 'higher' },
    get finish() {
      return next();
    },
    start(sim, { seed, track }) {
      speeds = [];
      const own = speedCameras(track.id);
      cameras = own.length > 0 ? own : SPREAD;
      sim.reset(seed);
    },
    step(sim) {
      if (sim.player.s >= next()) speeds.push(Math.max(0, sim.player.speed));
      return speeds.length === cameras.length ? this.stop(sim) : null;
    },
    stop: () => ({
      title: speeds.length === cameras.length ? 'All five cameras' : 'Run ended',
      won: speeds.length === cameras.length,
      place: null,
      headline: { label: 'Average at the cameras', value: mean(), unit: 'speed' },
      counts: speeds.length === cameras.length,
      figures: speeds.map((value, i) => ({ label: `Camera ${i + 1}`, value, unit: 'speed' })),
    }),
    show(sim, view) {
      view.distance = { now: Math.max(0, sim.player.s), of: next() };
      view.lap = null;
    },
  };
}
