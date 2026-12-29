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
/** And to a car that stands, where one that shot past may only be able to wait ahead of it. */
const CLOSE_STOPPED = 22;
const SLOW = 7;
const ARREST = 3;
/** A car off the throttle for this long, slow or facing backwards is not being driven along: patrol cars hold it. */
const IDLE = 0.6;
/**
 * Below this level an arrest takes longer, and none comes in the first seconds of a chase: both grow with the distance to
 * it. At 0.15, Relaxed, that is 6 s beside a patrol car and none before 32 s; at 0.5, Steady, 4.4 s and 20 s.
 */
const MERCY_BELOW = 0.8;
const MERCY_ARREST = 4.6;
const MERCY_GRACE = 40;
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

/** The numbers above are for the top level, 1. This much is taken off towards 0. */
const EASE = { sight: 45, hide: 1, heat: 3, pace: 21, skill: 0.14, slips: 4 };

/** Below the top level a patrol car sometimes loses touch: how often per second at most, for how long, and its speed then. */
const LAPSE = { chance: 0.007, seconds: 8, pace: 13 };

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
  /** Seconds that a car is still out of touch, and its usual speed. */
  let lapses = new Map<Rival, { left: number; readonly pace: number }>();
  let heat = 0;
  let time = 0;
  let hidden = 0;
  let arrest = 0;
  /** Seconds the player has been off the throttle. */
  let idle = 0;
  let bounty = 0;
  let caught = false;
  /** 0 on the top level .. 1. */
  let ease = 0;
  /** Nobody can hide from police that has not been there yet. */
  let seen = false;
  const sight = () => OUT_OF_SIGHT - EASE.sight * ease;
  const hide = () => HIDE - EASE.hide * ease;
  /** How far below the levels without mercy. */
  const mercy = () => Math.max(0, MERCY_BELOW - (1 - ease));
  const arrestTime = () => ARREST + MERCY_ARREST * mercy();

  const join = (sim: Simulation) => {
    const { s } = sim.player;
    // From behind at first; with more heat some wait ahead and pull out.
    const ahead = heat >= 3 && rng.chance(0.4);
    const at = ahead ? s + 330 : s - 0.7 * sight();
    const speed = ahead ? 18 : Math.max(30, sim.player.speed + 6);
    const side = rng.chance(0.5) ? -2 : 2;
    const rival = sim.addRival({ name: `Unit ${patrol.length + 1}`, kind: 'police', style: { pace: 56 + heat * 5 - EASE.pace * ease, caution: 1.5 - heat * 0.2, skill: PATROL[heat]!.skill - EASE.skill * ease, slips: 0.5 + EASE.slips * ease, seed: patrol.length + 7 }, spec: PATROL_CAR, config: patrolCar() }, at, side, speed);
    // They keep on the player's bumper instead of racing past.
    rival.racer.pilot.quarry = sim.dynamics;
    patrol.push(rival);
  };

  const outcome = (): Outcome => ({
    title: caught ? 'Busted' : hidden >= hide() ? 'Escaped' : 'You gave up',
    won: hidden >= hide() && !caught,
    place: null,
    // An arrest costs everything that was at stake.
    headline: { label: 'Bounty', value: caught ? 0 : Math.floor(bounty), unit: 'points' },
    // Getting caught is no result, however long it took.
    counts: hidden >= hide(),
    figures: [
      { label: 'Time on the run', value: time, unit: 'seconds' },
      { label: 'Heat', value: Math.floor(heat), unit: 'count' },
    ],
  });

  return {
    best: { label: 'Best bounty', unit: 'points', better: 'higher' },
    finish: null,
    start(sim, { seed, level: at }) {
      ease = 1 - at;
      seen = false;
      rng = new Rng(seed).fork('pursuit');
      patrol = [];
      lapses = new Map();
      heat = time = hidden = arrest = idle = bounty = 0;
      caught = false;
      sim.reset(seed);
    },
    step(sim, dt) {
      time += dt;
      const { player } = sim;
      if (time < HEAD_START) return null;
      const level = Math.min(Math.round(MOST_HEAT - EASE.heat * ease), 1 + Math.floor((time - HEAD_START) / HEAT_EVERY));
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

      idle = player.throttle < 0.1 ? idle + dt : 0;
      const holding = idle > IDLE || Math.abs(player.speed) < SLOW || Math.cos(player.yaw) < 0;

      for (const car of patrol) {
        const { pilot } = car.racer;
        pilot.holding = holding;
        const lapse = lapses.get(car);
        if (!lapse) {
          if (!rng.chance(LAPSE.chance * ease * dt)) continue;
          lapses.set(car, { left: LAPSE.seconds, pace: pilot.style.pace });
          pilot.style.pace = LAPSE.pace;
          pilot.quarry = null;
        } else if ((lapse.left -= dt) <= 0) {
          lapses.delete(car);
          pilot.style.pace = lapse.pace;
          pilot.quarry = sim.dynamics;
        }
      }

      const near = Math.min(Infinity, ...patrol.map(({ state }) => Math.hypot(state.s - player.s, state.x - player.x)));
      if (patrol.length < PATROL[heat]!.cars && (patrol.length === 0 ? hidden < 0.5 : near < sight())) join(sim);

      seen ||= near < sight();
      hidden = seen && near > sight() ? hidden + dt : 0;
      const early = time < HEAD_START + MERCY_GRACE * mercy();
      arrest = !early && near < (Math.abs(player.speed) < 1 ? CLOSE_STOPPED : CLOSE) && Math.abs(player.speed) < SLOW ? arrest + dt : Math.max(0, arrest - dt * 0.7);
      caught = arrest >= arrestTime();
      return caught || hidden >= hide() ? outcome() : null;
    },
    stop: () => outcome(),
    show(sim, view) {
      view.heat = heat;
      view.bust = Math.min(1, arrest / arrestTime());
      view.clock = { seconds: time, countdown: false };
      const behind = patrol.map(({ state }) => (sim.player.s - state.s) / Math.max(12, sim.player.speed)).filter((g) => g > 0);
      const ahead = patrol.map(({ state }) => (state.s - sim.player.s) / Math.max(12, sim.player.speed)).filter((g) => g > 0);
      view.gap = { ahead: ahead.length ? Math.min(...ahead) : null, behind: behind.length ? Math.min(...behind) : null };
    },
  };
}
