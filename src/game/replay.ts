import { KNOCK_SLOTS, type ConeKnocks } from '../core/cones';
import type { GameEvents } from '../core/events';
import type { PlayerState, TrafficCarState, VehicleState } from '../core/types';
import { TRAFFIC_SPECS } from '../core/vehicleSpecs';
import { Snapshot } from './rewind';
import type { Simulation } from './simulation';

/** Steps between two frames, 15 a second, and the longest recording: ten minutes. */
const EVERY = 8;
const MOST = 9000;
/** Cars that rub along a wall touch it at every step. */
const MOST_HITS = 20_000;
const MOST_KNOCKS = 2000;
/** A car that jumps further than this between two frames has been put somewhere else. */
const JUMP = 40;

type Car = VehicleState & Partial<PlayerState> & Partial<TrafficCarState>;
type Numbers = Record<string, number>;

/** What is mixed between two frames, and what is taken as it is. */
const SMOOTH = ['s', 'x', 'yaw', 'roll', 'pitch', 'bob', 'speed', 'steer', 'throttle', 'brake', 'slip', 'podSteer', 'rpm', 'thrust', 'damage', 'damageFlash', 'exhaustFlame', 'flash'] as const;
const PLAIN = ['gear', 'type', 'variant', 'indicator', 'hazard'] as const;
const WHEEL = ['steer', 'spin', 'travel', 'camber', 'slip', 'load', 'brakeHeat'] as const;

const sizeOf = (car: Car) => SMOOTH.length + PLAIN.length + (car.hits?.length ?? 0) + (car.wheels?.length ?? 0) * WHEEL.length;

/** Where everybody was during a run, for watching it again. Nothing is simulated a second time. */
export class Recording {
  private readonly frames: Float32Array[] = [];
  private cars: Car[] = [];
  private steps = 0;
  /** Contacts, for the sparks and the noise, with the step they came in. */
  private hits: { readonly step: number; readonly hit: GameEvents['game:contact'] }[] = [];
  private knocks: { readonly step: number; readonly knock: GameEvents['game:cone'] }[] = [];
  /** How many knocks the cones were last shown with. */
  private shown = -1;
  /** False once cars came or went: such a run cannot be shown. */
  private whole = true;

  constructor(private readonly sim: Simulation) {}

  private present(): Car[] {
    const { sim } = this;
    return [sim.player, ...sim.rivals, ...sim.traffic] as Car[];
  }

  clear(): void {
    this.frames.length = this.steps = 0;
    this.hits = [];
    this.knocks = [];
    this.cars = this.present();
    this.whole = true;
  }

  /** Seconds that can be shown; 0 when there is nothing worth watching. */
  get seconds(): number {
    return this.whole && this.frames.length > 15 ? ((this.frames.length - 1) * EVERY) / 120 : 0;
  }

  /** After every step of a run. */
  record(): void {
    if (this.steps++ % EVERY !== 0 || !this.whole || this.frames.length >= MOST) return;
    const now = this.present();
    if (now.length !== this.cars.length || now.some((car, i) => car !== this.cars[i])) {
      this.whole = false;
      this.frames.length = 0;
      return;
    }
    const frame = new Float32Array(2 + now.reduce((sum, car) => sum + sizeOf(car), 0));
    frame[0] = this.sim.feel.speed;
    frame[1] = this.sim.feel.accel;
    let at = 2;
    for (const car of now) {
      const values = car as unknown as Numbers;
      for (const key of SMOOTH) frame[at++] = values[key] ?? 0;
      for (const key of PLAIN) frame[at++] = values[key] ?? 0;
      for (const value of car.hits ?? []) frame[at++] = value;
      for (const wheel of car.wheels ?? []) for (const key of WHEEL) frame[at++] = wheel[key];
    }
    this.frames.push(frame);
  }

  /** Whenever cars touch something during a run. */
  touch(hit: GameEvents['game:contact']): void {
    if (this.whole && this.hits.length < MOST_HITS) this.hits.push({ step: this.steps, hit });
  }

  /** What was touched between two times, seconds. */
  between(from: number, to: number): GameEvents['game:contact'][] {
    return this.hits.filter(({ step }) => step >= from * 120 && step < to * 120).map(({ hit }) => hit);
  }

  /** Whenever a cone is knocked over during a run. */
  knock(knock: GameEvents['game:cone']): void {
    if (this.whole && this.knocks.length < MOST_KNOCKS) this.knocks.push({ step: this.steps, knock });
  }

  /** The cones knocked over between two times, seconds. */
  knockedBetween(from: number, to: number): GameEvents['game:cone'][] {
    return this.knocks.filter(({ step }) => step >= from * 120 && step < to * 120).map(({ knock }) => knock);
  }

  /** Lays the cones as they were at a time of the recording. `afresh` when something else may have moved them since. */
  layCones(seconds: number, cones: ConeKnocks, afresh = false): void {
    const { knocks } = this;
    let count = 0;
    while (count < knocks.length && knocks[count]!.step <= seconds * 120) count++;
    if (!afresh && count === this.shown) return;
    this.shown = count;
    cones.clear();
    for (let i = Math.max(0, count - KNOCK_SLOTS); i < count; i++) {
      const { step, knock } = knocks[i]!;
      // Each keeps its slot for as long as it is remembered.
      cones.set(i % KNOCK_SLOTS, knock.cone, knock.lap, step / 120, knock.vs, knock.vx, knock.vy);
    }
  }

  /** The player has gone back in time by so many steps: that part never happened. */
  cut(steps: number): void {
    this.steps = Math.max(0, this.steps - steps);
    this.frames.length = Math.min(this.frames.length, Math.ceil(this.steps / EVERY));
    this.hits = this.hits.filter(({ step }) => step < this.steps);
    this.knocks = this.knocks.filter(({ step }) => step < this.steps);
  }

  /** Whether anybody drives through a place at any time, with `room` metres to spare. `apart` gives the distance along the road. */
  passes(s: number, x: number, room: number, apart: (a: number, b: number) => number): boolean {
    let start = 2;
    return this.cars.some((car) => {
      const at = start;
      start += sizeOf(car);
      // Rivals carry a traffic type as well, but not its size.
      const spec = 'kind' in car || car === (this.sim.player as Car) ? null : TRAFFIC_SPECS[car.type ?? 0];
      const [long, wide] = spec ? [spec.length / 2, spec.width / 2] : [2.6, 1.05];
      // Up to four metres are driven between two frames.
      return this.frames.some((frame) => Math.abs(frame[at + 1]! - x) < wide + room && Math.abs(apart(frame[at]!, s)) < long + room + 2.5);
    });
  }

  /** Puts everybody where they were at a time of the recording. */
  show(seconds: number): void {
    const place = Math.min(this.frames.length - 1, Math.max(0, (seconds * 120) / EVERY));
    const from = this.frames[Math.floor(place)]!;
    const to = this.frames[Math.min(this.frames.length - 1, Math.floor(place) + 1)]!;
    const t = place - Math.floor(place);
    const { feel } = this.sim;
    feel.speed = from[0]! + (to[0]! - from[0]!) * t;
    feel.accel = from[1]! + (to[1]! - from[1]!) * t;
    let at = 2;
    for (const car of this.cars) {
      const values = car as unknown as Numbers;
      const mix = Math.abs(to[at]! - from[at]!) > JUMP ? 0 : t;
      const { s, x, yaw } = car;
      const read = (key: string, into: Numbers, share: number) => {
        // A traffic car has no gears, and must not get any.
        if (into[key] !== undefined) into[key] = from[at]! + (to[at]! - from[at]!) * share;
        at++;
      };
      for (const key of SMOOTH) read(key, values, mix);
      for (const key of PLAIN) read(key, values, 0);
      car.hits?.forEach((_, i, hits) => read(String(i), hits as unknown as Numbers, mix));
      for (const wheel of car.wheels ?? []) for (const key of WHEEL) read(key, wheel as unknown as Numbers, mix);
      const jumped = Math.abs(car.s - s) > JUMP;
      Object.assign(car, { prevS: jumped ? car.s : s, prevX: jumped ? car.x : x, prevYaw: jumped ? car.yaw : yaw });
    }
  }
}

/** Shows a recording and puts the simulation back as it was afterwards. */
export class Replay {
  now = 0;
  paused = false;
  /** 1 is as it was driven. */
  speed = 1;
  private before: Snapshot | null = null;

  constructor(
    private readonly sim: Simulation,
    readonly recording: Recording,
    /** Told about every contact as it is shown again. */
    private readonly touched: (hit: GameEvents['game:contact']) => void = () => {},
    /** The same for every cone knocked over. */
    private readonly knocked: (knock: GameEvents['game:cone']) => void = () => {},
  ) {}

  get active(): boolean {
    return this.before !== null;
  }

  start(): void {
    if (this.active || this.recording.seconds === 0) return;
    this.before = new Snapshot(this.sim);
    this.now = 0;
    this.paused = false;
    this.speed = 1;
    this.recording.show(0);
    this.recording.show(0);
    this.recording.layCones(0, this.sim.cones, true);
  }

  stop(): void {
    this.before?.restore();
    this.before = null;
  }

  /** Instead of a simulation step. Starts over at the end. */
  step(real: number): void {
    const dt = this.paused ? 0 : real * this.speed;
    const before = this.now;
    this.now = (this.now + dt) % this.recording.seconds;
    // What depends on the time of the run, such as sparks, moves and stands still with it.
    this.sim.time = this.now;
    this.sim.replayPaused = this.paused;
    if (this.now > before) {
      this.recording.between(before, this.now).forEach(this.touched);
      this.recording.knockedBetween(before, this.now).forEach(this.knocked);
    }
    this.recording.layCones(this.now, this.sim.cones);
    this.recording.show(this.now);
    const { camera, player } = this.sim;
    Object.assign(camera, { prevX: camera.x, prevYaw: camera.yaw, prevPull: camera.pull, prevShake: 0, shake: 0 });
    const far = Math.abs(camera.x - player.x) > 6;
    camera.x += (player.x - camera.x) * (far ? 1 : 1 - Math.exp(-dt * 7));
    camera.yaw += (player.yaw * 0.6 - camera.yaw) * (1 - Math.exp(-dt * 5));
    camera.pull = 0;
  }
}
