import type { Rules } from './rules';

const SECONDS = 90;
/** Every near miss buys a little time, less with each one, so that a run always ends. */
const BONUS = 2;
const FADE = 0.97;
/** Points lost in a crash, as a share of the score. */
const CRASH_COST = 0.1;

/** A minute and a half of weaving through traffic for points. */
export function scoreAttack(): Rules {
  let left = SECONDS;
  let misses = 0;
  let crashes = 0;
  let bonus = BONUS;

  return {
    best: { label: 'Best score', unit: 'points', better: 'higher' },
    finish: null,
    memory: {
      save: () => ({ left, misses, crashes, bonus }),
      load: (memory) => void ({ left, misses, crashes, bonus } = memory as { left: number; misses: number; crashes: number; bonus: number }),
    },
    start(sim, { seed }) {
      left = SECONDS;
      misses = crashes = 0;
      bonus = BONUS;
      sim.reset(seed);
    },
    step(sim, dt) {
      for (; misses < sim.nearMisses; misses++) {
        left += bonus;
        bonus *= FADE;
      }
      for (; crashes < sim.crashes; crashes++) sim.score *= 1 - CRASH_COST;
      left -= dt;
      return left <= 0 ? this.stop(sim) : null;
    },
    stop: (sim) => ({
      title: left <= 0 ? 'Time is up' : 'Run ended',
      won: left <= 0,
      place: null,
      headline: { label: 'Score', value: Math.floor(sim.score), unit: 'points' },
      counts: true,
      figures: [],
    }),
    show(_sim, view) {
      view.scored = true;
      view.clock = { seconds: Math.max(0, left), countdown: true };
    },
  };
}
