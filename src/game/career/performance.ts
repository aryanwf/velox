import { createPlayerState } from '../racer';
import { DEFAULT_ASSISTS } from '../car/aids';
import { Car } from '../car/car';
import type { CompoundId } from '../car/ground';
import { enginePower, type CarSpec } from '../car/spec';
import { WORKING_HEAT } from '../car/tyre';
import { neutral } from '../controls';
import { pad } from '../surface';
import { REFERENCE_LAPS } from './referenceLaps';

/** A car as it stands: its spec with everything fitted and set, and its tyres. */
export interface Build {
  readonly spec: CarSpec;
  readonly compound: CompoundId;
}

/** Measured on the test pad and calculated for a lap, the same way for every car. */
export interface Figures {
  /** Seconds from 0 to 100 km/h. */
  readonly sprint: number;
  /** m/s */
  readonly topSpeed: number;
  /** Metres from 100 km/h to a stop. */
  readonly braking: number;
  /** Most sideways acceleration at 100 km/h, in g. */
  readonly cornering: number;
  /** 0 to 1000 */
  readonly rating: number;
}

const HUNDRED = 100 / 3.6;
/** Rating of the stock H7, and how much one per cent of lap time is worth. */
const PAR = 500;
const PER_CENT = 24;
const G = 9.81;
/** Longer than a step of the game: accurate enough for figures, and twice as fast. */
const STEP = 1 / 60;
/** Steps of the car between two pauses when measuring ahead. */
const SLICE = 12;
/** Lap times of the stock H7 on the reference laps, seconds. */
let par: number[] | null = null;

const known = new Map<string, Figures>();

function onPad(build: Build, speed: number) {
  const player = createPlayerState();
  player.speed = speed;
  const car = new Car(player, build.spec);
  car.compound = build.compound;
  car.reset();
  // Rated on warm tyres, whatever they are.
  for (const tyre of car.tyres) tyre.temperature = WORKING_HEAT[build.compound][0] + 10;
  const ground = pad();
  return {
    player,
    car,
    drive: (throttle: number, brake: number, steer = 0) => car.step(STEP, { ...neutral(), throttle, brake, steer, digital: false }, DEFAULT_ASSISTS, ground),
  };
}

/** Where the engine and the air hold each other, in the best gear. */
function topSpeed(spec: CarSpec): number {
  const radius = spec.radius[spec.drive.front > 0.5 ? 0 : 1];
  const { car } = onPad({ spec, compound: 'street' }, 0);
  let best = 0;
  for (const ratio of spec.gears.ratios) {
    for (let v = 20; v < 130; v += 0.5) {
      const rpm = ((v / radius) * ratio * spec.gears.final * 30) / Math.PI;
      if (rpm > spec.engine.redline) break;
      const push = (car.drivetrain.torque(rpm) * ratio * spec.gears.final) / radius;
      if (push > spec.aero.drag * v * v + spec.tyres.rolling * spec.mass * 9.81) best = Math.max(best, v);
    }
  }
  return best;
}

/** Seconds for each reference lap, at the limit of the tyres, the engine and the brakes. */
export function laps({ spec }: Build, cornering: number): number[] {
  const downforce = (spec.aero.frontLift + spec.aero.rearLift) / (spec.mass * G);
  const drag = spec.aero.drag / spec.mass;
  const grip = cornering * 0.85;
  // The engine does nothing while the gears change.
  const power = (enginePower(spec) * (0.97 - 1.1 * spec.gears.shift)) / spec.mass;
  const brakes = cornering * G * (0.9 - 0.12 * spec.brakes.fade);
  return REFERENCE_LAPS.map(({ step, bends }) => {
    const count = bends.length;
    const speeds = bends.map((bend) => {
      const spare = bend / 1e4 - grip * downforce * G;
      return spare > 1e-6 ? Math.min(120, Math.sqrt((grip * G) / spare)) : 120;
    });
    /** What the tyres have left beside the corner. */
    const left = (i: number, v: number) => {
      const most = grip * G * (1 + downforce * v * v);
      const side = (v * v * bends[i]!) / 1e4;
      return Math.sqrt(Math.max(0, most * most - side * side));
    };
    // Twice round, so that the line feels the bends on both sides of it.
    for (let n = 0; n < 2 * count; n++) {
      const i = n % count;
      const next = (i + 1) % count;
      const v = speeds[i]!;
      const push = Math.min(left(i, v), power / Math.max(3, v)) - drag * v * v;
      speeds[next] = Math.min(speeds[next]!, Math.sqrt(Math.max(1, v * v + 2 * push * step)));
    }
    for (let n = 2 * count; n > 0; n--) {
      const i = n % count;
      const before = (i + count - 1) % count;
      const v = speeds[i]!;
      const pull = Math.min(left(i, v), brakes) + drag * v * v;
      speeds[before] = Math.min(speeds[before]!, Math.sqrt(v * v + 2 * pull * step));
    }
    return speeds.reduce((time, v, i) => time + (2 * step) / (v + speeds[(i + 1) % count]!), 0);
  });
}

const keyOf = (build: Build) => JSON.stringify(build);

/** Drives the car on the pad, pausing every few steps so that it can be spread over frames. */
function* measuring(build: Build, stock: Build): Generator<void, Figures> {
  const key = keyOf(build);
  const done = known.get(key);
  if (done) return done;
  if (!par && key !== keyOf(stock)) yield* measuring(stock, stock);

  let steps = 0;
  const launch = onPad(build, 0);
  let sprint = 0;
  while (launch.player.speed < HUNDRED && sprint < 20) {
    const before = launch.player.speed;
    launch.drive(1, 0);
    // The last step counts in part, so that small improvements show.
    sprint += STEP * Math.min(1, (HUNDRED - before) / Math.max(1e-6, launch.player.speed - before));
    if (++steps % SLICE === 0) yield;
  }
  const stop = onPad(build, HUNDRED);
  while (stop.player.speed > 0.3 && stop.player.s < 200) {
    stop.drive(0, 1);
    if (++steps % SLICE === 0) yield;
  }
  const turn = onPad(build, HUNDRED);
  let cornering = 0;
  for (let i = 1; i <= 120; i++) {
    turn.drive(0.45, 0, 1);
    if (i > 60) cornering += Math.abs(turn.car.lateral) / G / 60;
    if (++steps % SLICE === 0) yield;
  }
  const times = laps(build, cornering);
  par ??= times;
  const gain = times.reduce((sum, time, i) => sum + (par![i]! - time) / par![i]!, 0) / times.length;
  const rating = Math.round(Math.min(1000, Math.max(0, PAR + gain * 100 * PER_CENT)));
  const figures = { sprint, topSpeed: topSpeed(build.spec), braking: stop.player.s, cornering, rating };
  known.set(key, figures);
  return figures;
}

/** The figures of a car, at once. Remembered, because the garage asks again and again. */
export function measure(build: Build, stock: Build): Figures {
  const work = measuring(build, stock);
  for (;;) {
    const { done, value } = work.next();
    if (done) return value;
  }
}

let queue: { builds: Iterator<Build>; stock: Build; work: Generator<void, Figures> | null; busy: () => boolean } | null = null;
let waiting = false;

/** Measures these cars a few milliseconds at a time, so that `measure` has the answers when the garage asks. Replaces what was still to do, and waits while `busy`. */
export function measureAhead(builds: Iterable<Build>, stock: Build, busy: () => boolean = () => false): void {
  queue = { builds: builds[Symbol.iterator](), stock, work: null, busy };
  if (waiting) return;
  waiting = true;
  setTimeout(work, 200);
}

function work(): void {
  // Nobody looks at the garage while driving, and every frame is needed.
  if (queue?.busy()) {
    setTimeout(work, 500);
    return;
  }
  const until = performance.now() + 4;
  while (queue && performance.now() < until) {
    if (!queue.work) {
      const { done, value } = queue.builds.next();
      if (done) queue = null;
      else queue.work = measuring(value, queue.stock);
    } else if (queue.work.next().done) queue.work = null;
  }
  waiting = queue !== null;
  // Longer pauses than work, so that the picture keeps moving.
  if (waiting) setTimeout(work, 16);
}
