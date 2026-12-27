import { speedCameras } from '../../core/speedCameras';
import type { Rules } from './rules';

const TRAPS = 5;
/** Metres to the first trap, and between two of them, on a track without cameras of its own. */
const RUN_UP = 1800;
const APART = 1600;

/** As fast as possible past five speed cameras, spread over the route. */
export function speedTrap(): Rules {
  let speeds: number[] = [];
  let places: readonly number[] = [];
  const next = () => places[speeds.length] ?? RUN_UP + speeds.length * APART;
  const mean = () => (speeds.length ? speeds.reduce((a, b) => a + b, 0) / speeds.length : 0);

  return {
    best: { label: 'Best average', unit: 'speed', better: 'higher' },
    get finish() {
      return next();
    },
    memory: { save: () => [...speeds], load: (memory) => void (speeds = [...(memory as number[])]) },
    start(sim, { track, seed }) {
      speeds = [];
      places = speedCameras(track.id);
      sim.reset(seed);
    },
    step(sim) {
      if (sim.player.s >= next()) speeds.push(Math.max(0, sim.player.speed));
      return speeds.length === TRAPS ? this.stop(sim) : null;
    },
    stop: () => ({
      title: speeds.length === TRAPS ? 'All five cameras' : 'Run ended',
      won: speeds.length === TRAPS,
      place: null,
      headline: { label: 'Average at the cameras', value: mean(), unit: 'speed' },
      counts: speeds.length === TRAPS,
      figures: speeds.map((value, i) => ({ label: `Camera ${i + 1}`, value, unit: 'speed' })),
    }),
    show(sim, view) {
      view.distance = { now: Math.max(0, sim.player.s), of: next() };
      view.lap = null;
    },
  };
}
