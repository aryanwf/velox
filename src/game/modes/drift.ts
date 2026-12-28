import { finishLine } from '../../core/finishLine';
import type { Track } from '../../core/track';
import type { DriftView } from '../../core/ui';
import type { Simulation } from '../simulation';
import type { Mutable, Outcome, Rules } from './rules';

/** Radians between the nose and the way the car is going. A grip lap stays below the first almost all the time. */
const START = 0.24;
const END = 0.17;
/** Beyond this, or facing back down the road, the slide is lost. */
const MOST = 1.31;
const SPUN = Math.cos(1.75);
/** From here on a wider angle is worth no more. */
const FULL = 0.7;
/** Slower than this there is no drift, m/s. */
const PACE = 9;
/** Points for a metre of new road, before angle, speed and wall. */
const RATE = 10;
/** Speed that counts as it is, m/s. */
const USUAL = 22;
/** Metres from a wall within which a slide is worth more, up to twice as much. */
const NEAR = 2;
/** Where the ploughed snow lies when the barrier is further out. */
const BANK = 0.45;
/** Closer to the barrier than this is touching it. */
const TOUCH = 0.02;
/** Seconds of clean driving that bank the combo. */
export const BANK_SECONDS = 2;
/** A slide counts for the multiplier once it has covered this many metres. */
const LINK = 12;
const MOST_TIMES = 4;
/** Points of one slide from which it is called good, great and superb. */
const GRADES = [150, 500, 1200] as const;
/**
 * Road tyres that hold this much are hard to get sideways on asphalt, and their slides are worth more: about twice as
 * much on the hypercar. On snow every car slides.
 */
const HELD = 1.35;
const HELD_WORTH = 6;
/** The car rolls up to the line at this speed, m/s. */
const ROLLING = 14;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export interface DriftFormat {
  /** Laps of a circuit; without it the run ends at the finish line of the road. */
  readonly laps?: number;
}

const fresh = () => ({
  total: 0,
  combo: 0,
  links: 0,
  /** Points and metres of the slide under way, and the side it slides to, 0 when gripping. */
  slide: 0,
  metres: 0,
  side: 0,
  clean: 0,
  /** Road that has been driven already pays no more. */
  furthest: 0,
  /** After a loss, until the car runs straight again. */
  blocked: false,
  crashes: 0,
  resets: 0,
  /** Best slide of the open combo, and of all that have been banked. */
  open: 0,
  best: 0,
  chain: 0,
  banked: 0,
  lost: 0,
  last: 0,
  close: false,
});

/**
 * Points for sliding: more for a wide angle, for speed and close to a wall. Linked slides multiply each other and are
 * banked by driving cleanly for a moment; touching anything, spinning or resetting the car loses what is open.
 */
export function drift({ laps }: DriftFormat = {}): Rules {
  let track!: Track;
  let distance = 0;
  let time = 0;
  /** What a slide of this car is worth. */
  let worth = 1;
  let state = fresh();
  const view: Mutable<DriftView> = { points: 0, times: 1, left: 0, grade: 0, close: false, banked: 0, lost: 0, last: 0 };
  const lapView = { now: 1, of: laps ?? 1 };
  const clockView = { seconds: 0, countdown: false };
  const distanceView = { now: 0, of: 0 };

  const times = () => clamp(state.links, 1, MOST_TIMES);

  const endSlide = () => {
    state.open = Math.max(state.open, state.slide);
    state.slide = state.metres = state.side = 0;
    state.close = false;
  };
  const clear = () => {
    state.combo = state.links = state.open = state.clean = 0;
  };
  const bank = () => {
    endSlide();
    const points = Math.round(state.combo * times());
    if (points > 0) {
      state.total += points;
      state.best = Math.max(state.best, Math.round(state.open));
      state.chain = Math.max(state.chain, times());
      state.last = points;
      state.banked++;
    }
    clear();
  };
  const lose = () => {
    const points = Math.round(state.combo * times());
    if (points > 0) {
      state.last = points;
      state.lost++;
    }
    endSlide();
    clear();
    state.blocked = true;
  };

  const follow = (sim: Simulation, dt: number) => {
    const { player: p, dynamics: car } = sim;
    const sin = Math.sin(p.yaw);
    const cos = Math.cos(p.yaw);
    /** Speed along the nose and to its right. */
    const u = p.speed * cos - car.vx * sin;
    const w = p.speed * sin + car.vx * cos;
    const speed = Math.hypot(u, w);
    const angle = Math.atan2(w, u);
    const wide = Math.abs(angle);
    const gained = Math.max(0, p.s - state.furthest);
    state.furthest = Math.max(state.furthest, p.s);

    const reach = car.halfLength * Math.abs(sin) + car.halfWidth * Math.abs(cos);
    const toLeft = p.x - reach - track.edge(p.s, -1);
    const toRight = track.edge(p.s, 1) - p.x - reach;
    const gap = Math.min(toLeft, toRight);
    const hurt = sim.crashes > state.crashes || sim.me.resets > state.resets || gap + track.runoff < TOUCH;
    state.crashes = sim.crashes;
    state.resets = sim.me.resets;

    if (hurt || cos < SPUN || (speed > 4 && wide > MOST)) return lose();
    if (state.blocked) {
      state.blocked = wide >= END || cos < 0.9;
      return;
    }
    const side = angle < 0 ? -1 : 1;
    if (state.side !== 0 && (wide < END || side !== state.side || speed < PACE)) endSlide();
    if (state.side === 0 && wide >= START && speed >= PACE) state.side = side;
    if (state.side !== 0) {
      state.clean = 0;
      const near = Math.min(toLeft, toRight) + Math.min(BANK, track.runoff);
      // Past the snow bank there is no wall to be close to.
      const wall = near >= 0 && near < NEAR ? 1 - near / NEAR : 0;
      state.close = wall > 0.5;
      const points = gained * RATE * (0.4 + 0.6 * clamp((wide - START) / (FULL - START), 0, 1)) * clamp(speed / USUAL, 0.5, 1.5) * (1 + wall) * worth;
      state.combo += points;
      state.slide += points;
      if (state.metres < LINK && state.metres + gained >= LINK) state.links++;
      state.metres += gained;
    } else if (state.combo > 0 && wide < END && u > PACE / 2) {
      state.clean += dt;
      if (state.clean >= BANK_SECONDS) bank();
    }
  };

  const outcome = (done: boolean): Outcome => ({
    title: done ? 'Run complete' : 'Run ended',
    // A run without a single banked slide earns nothing.
    won: done && state.total > 0,
    place: null,
    headline: { label: 'Drift score', value: state.total, unit: 'points' },
    counts: true,
    figures: [
      { label: 'Best drift', value: state.best, unit: 'points' },
      { label: 'Best combo', value: state.chain, unit: 'count' },
      // Said, because the same slide scores more in such a car.
      ...(worth > 1.005 ? [{ label: 'Grippy car bonus', value: worth - 1, unit: 'percent' as const }] : []),
    ],
  });

  return {
    best: { label: 'Best drift score', unit: 'points', better: 'higher' },
    get finish() {
      return laps === undefined ? distance : null;
    },
    memory: {
      save: () => ({ time, state: { ...state } }),
      load(memory) {
        const saved = memory as { time: number; state: ReturnType<typeof fresh> };
        time = saved.time;
        state = { ...saved.state };
      },
    },
    start(sim, { track: on, seed }) {
      track = on;
      distance = laps === undefined ? finishLine(track) : laps * track.length;
      distanceView.of = distance;
      time = 0;
      const { front, rear } = sim.dynamics.spec.tyres;
      worth = track.map === 'snow' ? 1 : 1 + HELD_WORTH * Math.max(0, (front + rear) / 2 - HELD);
      state = fresh();
      sim.reset(seed, { speed: ROLLING, traffic: 0 });
      // The extra help would end slides that are meant to be held.
      sim.dynamics.aids.plain = true;
      state.furthest = sim.player.s;
    },
    step(sim, dt) {
      time += dt;
      follow(sim, dt);
      const done = sim.player.s >= distance;
      // Crossing the line in a slide is as good as driving out of it.
      if (done) bank();
      sim.score = state.total;
      return done ? outcome(true) : null;
    },
    stop: () => outcome(false),
    show(sim, session) {
      view.points = state.combo;
      view.times = times();
      view.left = state.combo <= 0 ? 0 : 1 - state.clean / BANK_SECONDS;
      view.grade = state.slide >= GRADES[2] ? 3 : state.slide >= GRADES[1] ? 2 : state.slide >= GRADES[0] ? 1 : 0;
      view.close = state.close;
      view.banked = state.banked;
      view.lost = state.lost;
      view.last = state.last;
      session.drift = view;
      session.scored = true;
      clockView.seconds = time;
      session.clock = clockView;
      distanceView.now = Math.max(0, sim.player.s);
      session.distance = distanceView;
      if (laps !== undefined) {
        lapView.now = clamp(Math.floor(sim.player.s / track.length) + 1, 1, laps);
        session.lap = lapView;
      }
      session.wrongWay = Math.abs(sim.player.yaw) > 1.9 && Math.abs(sim.player.speed) > 3;
    },
  };
}
