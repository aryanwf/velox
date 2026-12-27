import { Rng } from '../../core/rng';
import { defaultVehicleConfig } from '../../core/vehicleConfig';
import { PATROL_CAR } from '../car/cars';
import type { Rival, Simulation } from '../simulation';
import type { Outcome, Rules } from './rules';

/** Seconds until the first patrol car notices, and between two steps of heat. */
const HEAD_START = 6;
const HEAT_EVERY = 24;
const MOST_HEAT = 5;
/** Metres from which nobody sees the player any more, and how long that has to last. */
const OUT_OF_SIGHT = 160;
const HIDE = 7;
/** An arrest: slow, with a patrol car this close, for this long. */
const CLOSE = 12;
const SLOW = 7;
const ARREST = 3;
/** Patrol cars that have fallen this far behind give up, and a new one joins from ahead or behind. */
const GIVE_UP = 420;
/** And those who have shot past this far. */
const OVERSHOT = 360;

/** Police cars by heat: how many, and how well they drive. Early ones are slower than the player's car, late ones are not. */
const PATROL = [
  { cars: 0, skill: 0 },
  { cars: 1, skill: 0.55 },
  { cars: 1, skill: 0.62 },
  { cars: 2, skill: 0.68 },
  { cars: 3, skill: 0.75 },
  { cars: 4, skill: 0.82 },
] as const;

/** Points per second on the run, by heat; crashing into patrol cars pays extra. */
const BOUNTY = 40;

function patrolCar() {
  const config = defaultVehicleConfig();
  config.paint.primary = { color: '#0d1a33', finish: 'gloss' };
  config.paint.secondary = { color: '#e8ecef', finish: 'gloss' };
  config.livery = 'none';
  config.number = '';
  config.wear = 0.1;
  return config;
}

/** Get away from the police. The longer it takes, the more of them come, and the more the escape is worth. */
export function pursuit(): Rules {
  let rng = new Rng(1);
  let patrol: Rival[] = [];
  let heat = 0;
  let time = 0;
  let hidden = 0;
  let arrest = 0;
  let bounty = 0;
  let caught = false;

  const join = (sim: Simulation) => {
    const { s } = sim.player;
    // From behind at first; with more heat some wait ahead and pull out.
    const ahead = heat >= 3 && rng.chance(0.4);
    const at = ahead ? s + 330 : s - 150;
    const speed = ahead ? 18 : Math.max(30, sim.player.speed + 6);
    const side = rng.chance(0.5) ? -2 : 2;
    const rival = sim.addRival({ name: `Unit ${patrol.length + 1}`, kind: 'police', style: { pace: 56 + heat * 5, caution: 1.5 - heat * 0.2, skill: PATROL[heat]!.skill, slips: 0.5, seed: patrol.length + 7 }, spec: PATROL_CAR, config: patrolCar() }, at, side, speed);
    // They keep on the player's bumper instead of racing past.
    rival.racer.pilot.quarry = sim.dynamics;
    patrol.push(rival);
  };

  const outcome = (): Outcome => ({
    title: caught ? 'Busted' : hidden >= HIDE ? 'Escaped' : 'You gave up',
    won: hidden >= HIDE && !caught,
    place: null,
    // An arrest costs everything that was at stake.
    headline: { label: 'Bounty', value: caught ? 0 : Math.floor(bounty), unit: 'points' },
    // Getting caught is no result, however long it took.
    counts: hidden >= HIDE,
    figures: [
      { label: 'Time on the run', value: time, unit: 'seconds' },
      { label: 'Heat', value: Math.floor(heat), unit: 'count' },
    ],
  });

  return {
    best: { label: 'Best bounty', unit: 'points', better: 'higher' },
    finish: null,
    start(sim, { seed }) {
      rng = new Rng(seed).fork('pursuit');
      patrol = [];
      heat = time = hidden = arrest = bounty = 0;
      caught = false;
      sim.reset(seed);
    },
    step(sim, dt) {
      time += dt;
      const { player } = sim;
      if (time < HEAD_START) return null;
      const level = Math.min(MOST_HEAT, 1 + Math.floor((time - HEAD_START) / HEAT_EVERY));
      if (level !== heat) heat = level;
      bounty += BOUNTY * heat * dt * (player.speed > 15 ? 1 : 0.2);

      const active = patrol.filter(({ state }) => state.s - player.s > -GIVE_UP && state.s - player.s < OVERSHOT && state.damage < 1);
      patrol.filter((p) => !active.includes(p)).forEach(({ state }) => {
        if (state.damage >= 1 && Math.abs(state.s - player.s) < GIVE_UP) bounty += 500;
      });
      if (active.length !== patrol.length) {
        // The list of rivals keeps its order for the map, so those who gave up only stop taking part.
        patrol.filter((p) => !active.includes(p)).forEach((p) => sim.retire(p));
        patrol = active;
      }

      const near = Math.min(Infinity, ...patrol.map(({ state }) => Math.hypot(state.s - player.s, state.x - player.x)));
      if (patrol.length < PATROL[heat]!.cars && (patrol.length === 0 ? hidden < 0.5 : near < OUT_OF_SIGHT)) join(sim);

      hidden = near > OUT_OF_SIGHT ? hidden + dt : 0;
      arrest = near < CLOSE && Math.abs(player.speed) < SLOW ? arrest + dt : Math.max(0, arrest - dt * 0.7);
      caught = arrest >= ARREST;
      return caught || hidden >= HIDE ? outcome() : null;
    },
    stop: () => outcome(),
    show(sim, view) {
      view.heat = heat;
      view.bust = Math.min(1, arrest / ARREST);
      view.clock = { seconds: time, countdown: false };
      const behind = patrol.map(({ state }) => (sim.player.s - state.s) / Math.max(12, sim.player.speed)).filter((g) => g > 0);
      const ahead = patrol.map(({ state }) => (state.s - sim.player.s) / Math.max(12, sim.player.speed)).filter((g) => g > 0);
      view.gap = { ahead: ahead.length ? Math.min(...ahead) : null, behind: behind.length ? Math.min(...behind) : null };
    },
  };
}
