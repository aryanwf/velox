import { finishLine } from '../../core/finishLine';
import { Rng } from '../../core/rng';
import type { Track } from '../../core/track';
import type { Entrant } from '../../core/ui';
import { defaultVehicleConfig, RALLY_RIVALS, type HexColor, type VehicleConfig, type VehicleModelId } from '../../core/vehicleConfig';
import { carOf } from '../car/cars';
import { fit, type Fitted } from '../career/upgrades';
import type { PilotStyle } from '../pilot';
import type { Simulation } from '../simulation';
import { LapCounter, TOP_PACE } from './laps';
import type { Outcome, Rules } from './rules';

const COUNTDOWN = 3;
/** Whoever is still driving this long after the winner gets no time, seconds; in a long race, as long again as the winner took. */
const TIME_LIMIT = 120;
/** Metres between two cars that have stopped after the finish. */
const PARKING = 9;

export interface RaceFormat {
  /** Laps of a circuit, or metres of a sprint. */
  readonly laps?: number;
  readonly metres?: number;
  readonly opponents: number;
  readonly traffic: number;
  /** What the opponents' cars have fitted. */
  readonly kit?: Fitted;
  /** The same for single models, in place of `kit`. */
  readonly kits?: Partial<Record<VehicleModelId, Fitted>>;
  /** Added to the share of the grip they use, where their cars are better than the player's first one. */
  readonly ease?: number;
  /** Their cars, from the front of the grid, starting over when there are more drivers. The H7 by default. */
  readonly cars?: readonly VehicleModelId[];
}

interface Driver {
  readonly name: string;
  readonly number: string;
  readonly color: HexColor;
  readonly glow: HexColor;
  /** Offset to the level of the event: how much of the grip this driver uses. */
  readonly talent: number;
  readonly caution: number;
  /** Lapses of attention per minute. */
  readonly slips: number;
}

/** Levels below this are Relaxed, levels from the next one Sharp and Works. */
const EASY = 0.3;
const HARD = 0.7;
/**
 * Share of the grip that opponents use at a level from 0 to 1, before talent and form. An average player uses about 0.63:
 * that wins nearly always on the easiest level and is mostly among the first three on the standard one. Somebody who
 * makes mistakes can win on the easiest. Only the top level is near the limit.
 */
const paceOf = (level: number) => (level < EASY ? 0.43 : level < HARD ? 0.515 : 0.513 - 0.139 * level + 0.346 * level * level);
/** Fastest they go on a straight, m/s: on wide open roads the bends alone would make no difference between the levels. */
const boldnessOf = (level: number, traffic: boolean) =>
  traffic ? (level < EASY ? 40 : 46.6 - 34.9 * level + 71.3 * level * level) : 66.9 - 52 * level + 80 * level * level;
/** Room wanted in traffic: on the lower levels they overtake with care, or everybody would be held up alike. */
const careOf = (level: number) => 1.7 - 0.7 * level;
/**
 * Where the player starts, 0 in front. Third on the easiest level, so that nobody has to fight through the whole field
 * first, and on the two upper ones, where nobody could win from the back. Last on the standard one.
 */
const startOf = (level: number, opponents: number) => (level >= EASY && level < HARD ? opponents : Math.min(2, opponents));
/** How much of a driver's talent shows. More, and the best one drives away while the player is still among the last. */
const TALENT = 0.6;
/** How much more often they lose their attention on the lower levels. Not more than this, because in a long race it adds up to a kilometre. */
const slipsOf = (level: number) => Math.min(1.35, 2.2 - 1.7 * level);

/** Everyone has a character. Nobody is adjusted to the player: a good start or a crash stays worth what it is. */
const DRIVERS: readonly Driver[] = [
  { name: 'Sable Anand', number: '11', color: '#1c1f26', glow: '#ff4fd8', talent: 0.05, caution: 0.7, slips: 0.4 },
  { name: 'Mira Voss', number: '23', color: '#b3202a', glow: '#ffb04a', talent: 0.04, caution: 0.5, slips: 1.4 },
  { name: 'Tobi Okoro', number: '4', color: '#1f5fa8', glow: '#7fe0ff', talent: 0.02, caution: 0.85, slips: 0.3 },
  { name: 'Juno Reyes', number: '88', color: '#d8dde0', glow: '#8affc1', talent: 0, caution: 0.7, slips: 0.8 },
  { name: 'Dax Lindqvist', number: '60', color: '#3f7d3a', glow: '#c8ff5a', talent: -0.02, caution: 0.95, slips: 0.6 },
  { name: 'Noor Haddad', number: '17', color: '#e2731d', glow: '#ffe08a', talent: -0.04, caution: 0.6, slips: 1.6 },
  { name: 'Pike Moreau', number: '52', color: '#5a3b7a', glow: '#c79bff', talent: -0.06, caution: 1, slips: 0.9 },
];

function look({ number, color, glow }: Driver, model: VehicleModelId, place: number): VehicleConfig {
  const config = defaultVehicleConfig(model);
  config.number = number;
  if (model === 'hatch') {
    // Works cars: the lettering and black parts of the player's hatch, in another colour.
    config.paint.primary.color = RALLY_RIVALS[place % RALLY_RIVALS.length]!;
    return config;
  }
  config.paint.primary = { color, finish: 'gloss' };
  config.paint.secondary = { color, finish: 'gloss' };
  config.paint.accent = { color: '#101214', finish: 'satin' };
  config.livery = 'stripes';
  config.glow = glow;
  config.wear = 0.2;
  return config;
}

/** Progress of one car, the player being entry 0. */
interface Entry {
  readonly name: string;
  readonly car: string;
  readonly player: boolean;
  s: number;
  readonly counter: LapCounter;
  lapStart: number;
  bestLap: number | null;
  lastLap: number | null;
  finished: number | null;
}

/** Laps or a sprint against others, from a standing start to the finish line. */
export function race(format: RaceFormat): Rules {
  let track!: Track;
  let entries: Entry[] = [];
  let sector: { lap: number; number: number; seconds: number; delta: number | null } | null = null;
  let bestSectors: number[] = [];
  let sectors: number[] = [];
  let distance = 0;
  /** Seconds until the start signal; null on the grid. */
  let countdown: number | null = null;
  let green = 0;

  const circuit = format.laps !== undefined;
  /** After a sprint everybody stops one behind the other, before the road ends. A circuit goes on. */
  const parking = (place: number) => (circuit ? null : { line: distance, stop: Math.min(distance + 400, track.closed ? Infinity : track.length - 20) - place * PARKING });
  const models = format.cars ?? ['h7'];
  const order = () => [...entries].sort((a, b) => (a.finished ?? Infinity) - (b.finished ?? Infinity) || b.s - a.s);
  const table = (): Entrant[] => order().map((e, i) => ({ place: i + 1, name: e.name, car: e.car, rating: null, player: e.player }));
  const me = () => entries[0]!;
  const placeNow = () => ({ now: order().indexOf(me()) + 1, of: entries.length });

  const outcome = (sim: Simulation, done: boolean): Outcome => {
    const place = done ? placeNow() : { now: entries.length, of: entries.length };
    const winner = order()[0]!;
    const time = me().finished ?? sim.time - green;
    // Those still driving get a time from the speed they have kept so far.
    const estimate = (e: Entry) => (e.s > 50 ? ((sim.time - green) * distance) / e.s : null);
    const seconds = (e: Entry) => e.finished ?? (e.player ? null : estimate(e));
    const best = winner.finished ?? time;
    // Somebody who is only slower gets a time, however far ahead the winner is; somebody who has hardly moved does not.
    const limit = best + Math.max(TIME_LIMIT, best);
    // The limit is for the estimates only: whoever has finished has a time of their own.
    const classified = (e: Entry) => {
      const at = seconds(e);
      return e.finished ?? (at !== null && at < limit ? at : null);
    };
    const standings = order().map((e, i) => ({ place: i + 1, name: e.name, car: e.car, rating: null, player: e.player, seconds: classified(e), bestLap: circuit ? e.bestLap : null }));
    return {
      title: !done ? 'Retired' : entries.length === 1 ? 'Stage complete' : place.now === 1 ? 'You win' : place.now <= 3 ? 'On the podium' : 'Race finished',
      won: done && place.now === 1,
      place: entries.length > 1 ? place : null,
      headline: done ? { label: 'Race time', value: time, unit: 'seconds' } : { label: 'Distance', value: Math.max(0, sim.player.s), unit: 'metres' },
      counts: done,
      figures: [
        ...(done && place.now > 1 ? [{ label: 'Behind the winner', value: time - (seconds(winner) ?? time), unit: 'seconds' } as const] : []),
        ...(circuit && me().bestLap !== null ? [{ label: 'Best lap', value: me().bestLap!, unit: 'seconds' } as const] : []),
      ],
      standings,
    };
  };

  /** Lap and split times of one car after it moved to `s`. */
  const follow = (e: Entry, s: number, now: number) => {
    e.s = s;
    if (e.finished !== null || s < 0) return;
    const passed = circuit ? e.counter.pass(s) : null;
    if (e.player && passed) {
      const seconds = now - e.lapStart;
      const best = bestSectors[passed - 1];
      sectors[passed - 1] = seconds;
      sector = { lap: e.counter.laps + 1, number: passed, seconds, delta: best === undefined ? null : seconds - best };
    }
    if (passed === 0 && e.counter.laps > 0) {
      e.lastLap = now - e.lapStart;
      e.lapStart = now;
      if (e.bestLap === null || e.lastLap < e.bestLap) {
        if (e.player) bestSectors = [...sectors];
        e.bestLap = e.lastLap;
      }
    }
    if (s >= distance) e.finished = now;
  };

  return {
    least: (on) => (circuit ? format.laps! * on.length : Math.min(format.metres!, finishLine(on))) / TOP_PACE,
    best: { label: 'Best race time', unit: 'seconds', better: 'lower' },
    get finish() {
      // Circuits have a gantry of their own.
      return circuit ? null : distance;
    },
    start(sim, { track: on, seed, level }) {
      track = on;
      distance = circuit ? format.laps! * track.length : Math.min(format.metres!, track.closed ? Infinity : finishLine(track));
      countdown = null;
      green = 0;
      sector = null;
      sectors = [];
      bestSectors = [];
      const rng = new Rng(seed).fork('race');
      const field = DRIVERS.slice(0, format.opponents);
      // The best start in front.
      const place = startOf(level, field.length);
      const last = track.gridSlot(place);
      sim.reset(seed, { ...last, speed: 0, traffic: format.traffic });
      sim.held = true;
      sim.me.pilot.finish = parking(0);
      entries = [{ name: 'You', car: sim.dynamics.spec.name, player: true, s: last.s, counter: new LapCounter(track), lapStart: 0, bestLap: null, lastLap: null, finished: null }];
      field.forEach((driver, i) => {
        const slot = track.gridSlot(i < place ? i : i + 1);
        const form = rng.range(-0.015, 0.015);
        const style: PilotStyle = { pace: boldnessOf(level, format.traffic > 0), caution: driver.caution * (format.traffic > 0 ? careOf(level) : 1), skill: paceOf(level) + (format.ease ?? 0) + driver.talent * TALENT + form, slips: driver.slips * slipsOf(level), seed: seed * 31 + i };
        const { model, name: car, spec: stock } = carOf(models[i % models.length]!);
        const { spec } = fit(stock, format.kits?.[model] ?? format.kit ?? {});
        const { pilot } = sim.addRival({ name: driver.name, kind: 'racer', style, spec, config: look(driver, model, i) }, slot.s, slot.x, 0).racer;
        pilot.reaction = rng.range(0.1, 0.6);
        pilot.finish = parking(i + 1);
        entries.push({ name: driver.name, car, player: false, s: slot.s, counter: new LapCounter(track), lapStart: 0, bestLap: null, lastLap: null, finished: null });
      });
    },
    memory: {
      save: () => structuredClone({ entries: entries.map(({ counter, ...e }) => ({ ...e, passed: counter.passed })), sector, bestSectors, sectors, countdown, green }),
      load(memory) {
        let cars: (Omit<Entry, 'counter'> & { passed: number })[];
        ({ entries: cars, sector, bestSectors, sectors, countdown, green } = structuredClone(memory) as {
          entries: typeof cars; sector: typeof sector; bestSectors: number[]; sectors: number[]; countdown: number | null; green: number;
        });
        entries = cars.map(({ passed, ...e }) => ({ ...e, counter: new LapCounter(track, passed) }));
      },
    },
    entrants: () => (countdown === null ? table() : []),
    launch() {
      countdown = COUNTDOWN;
    },
    step(sim, dt) {
      if (countdown === null) return null;
      if (countdown > 0) {
        countdown = Math.max(0, countdown - dt);
        if (countdown > 0) return null;
        sim.held = false;
        green = sim.time;
      }
      const now = sim.time - green;
      follow(me(), sim.player.s, now);
      sim.rivals.forEach((rival, i) => follow(entries[i + 1]!, rival.s, now));
      return me().finished !== null ? outcome(sim, true) : null;
    },
    stop: (sim) => outcome(sim, false),
    show(sim, view) {
      const now = Math.max(0, sim.time - green);
      const running = countdown === 0;
      const { player } = sim;
      view.place = entries.length > 1 ? placeNow() : null;
      view.startsIn = countdown;
      view.distance = { now: Math.max(0, player.s), of: distance };
      view.lap = circuit ? { now: Math.min(format.laps!, me().counter.laps + 1), of: format.laps! } : null;
      view.clock = { seconds: running ? now : 0, countdown: false };
      view.timing = circuit ? { current: running ? now - me().lapStart : 0, last: me().lastLap, best: me().bestLap, split: sector } : null;
      view.wrongWay = running && Math.abs(player.yaw) > 1.9 && Math.abs(player.speed) > 3;
      const pace = Math.max(12, player.speed);
      let ahead: number | null = null;
      let behind: number | null = null;
      for (const { s } of sim.rivals) {
        const gap = (s - player.s) / pace;
        if (gap > 0) ahead = Math.min(ahead ?? Infinity, gap);
        else behind = Math.min(behind ?? Infinity, -gap);
      }
      view.gap = { ahead, behind };
    },
  };
}

