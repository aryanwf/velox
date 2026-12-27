import type { Rules } from './rules';

export const freeRun = (): Rules => ({
  best: { label: 'Best score', unit: 'points', better: 'higher' },
  finish: null,
  memory: { save: () => null, load: () => {} },
  start(sim, { seed }) {
    sim.reset(seed);
  },
  step: () => null,
  stop: (sim) => ({
    title: 'Run complete',
    won: true,
    place: null,
    headline: { label: 'Score', value: Math.floor(sim.score), unit: 'points' },
    counts: true,
    figures: [],
  }),
  show(_sim, view) {
    view.scored = true;
  },
});
