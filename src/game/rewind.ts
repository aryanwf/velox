import { ConeKnocks } from '../core/cones';
import { Rng } from '../core/rng';
import type { VehicleState } from '../core/types';
import { Aids } from './car/aids';
import { Car } from './car/car';
import { Drivetrain } from './car/drivetrain';
import { Tyre } from './car/tyre';
import type { Memory } from './modes/rules';
import { Pilot } from './pilot';
import { Racer } from './racer';
import { Simulation } from './simulation';
import { Traffic } from './traffic';
import { TrafficCar } from './trafficCar';

/** Steps between two snapshots, 12 a second, and how many are kept: fifteen seconds. */
const EVERY = 10;
const KEPT = 180;
/** How much faster than driving it runs backwards. */
const PACE = 1.7;
/** A car that jumps further than this between two snapshots has been recycled. */
const JUMP = 40;

/** Classes whose fields are the state of the game. Anything else, such as a track or the event bus, stays as it is. */
const STATEFUL = new Set<unknown>([Simulation, Racer, Car, Aids, Drivetrain, Tyre, Pilot, Traffic, TrafficCar, Rng, ConeKnocks, Object, Array, Map, Uint8Array, Float32Array, Float64Array]);

type Bag = Record<string, unknown>;

/** Stands among the values for a number, which is kept apart: in a list every number would be an object of its own. */
const NUMBER = Symbol();

/**
 * A snapshot is taken 12 times a second, so what it needs only while being taken is kept for the next one: the lists it
 * is collected in, which are then copied at their exact length, the names of each object's fields, shared between
 * snapshots while they stay the same, and in which round each object was last seen.
 */
const found: object[] = [];
const shaped: (readonly string[] | number)[] = [];
const gathered: unknown[] = [];
let digits = new Float64Array(4096);
const fields = new WeakMap<object, readonly string[]>();
const seen = new WeakMap<object, number>();
let round = 0;

function namesOf(target: object): readonly string[] {
  const known = fields.get(target);
  if (known) {
    let i = 0;
    for (const name in target) if (known[i++] !== name) i = Infinity;
    if (i === known.length) return known;
  }
  const names = Object.keys(target);
  fields.set(target, names);
  return names;
}

/** Everything reachable from the simulation, field by field. Objects keep their identity when it is put back. */
export class Snapshot {
  private readonly targets: object[];
  /** For each target the names of its fields, or the length of a list. */
  private readonly shapes: (readonly string[] | number)[];
  /** The values of all targets, one after the other. */
  private readonly values: unknown[];
  private readonly numbers: Float64Array;
  private readonly buffers: { target: Float32Array; values: Float32Array }[] = [];

  constructor(root: object) {
    round++;
    let objects = 0;
    let values = 0;
    let numbers = 0;
    const keep = (value: unknown) => {
      if (typeof value !== 'number') gathered[values++] = value;
      else {
        if (numbers === digits.length) {
          const more = new Float64Array(2 * numbers);
          more.set(digits);
          digits = more;
        }
        digits[numbers++] = value;
        gathered[values++] = NUMBER;
      }
    };
    const visit = (value: unknown) => {
      if (typeof value !== 'object' || value === null || seen.get(value) === round) return;
      const kind = (value as object).constructor;
      if (!STATEFUL.has(kind)) return;
      seen.set(value, round);
      if (value instanceof Map) {
        // Members only change when a run starts, which clears all snapshots.
        for (const [key, entry] of value) {
          visit(key);
          visit(entry);
        }
      } else if (ArrayBuffer.isView(value)) {
        const target = value as Float32Array;
        this.buffers.push({ target, values: target.slice() });
      } else {
        const from = values;
        found[objects] = value;
        if (Array.isArray(value)) {
          shaped[objects++] = value.length;
          for (let i = 0; i < value.length; i++) keep(value[i]);
        } else {
          const names = namesOf(value);
          shaped[objects++] = names;
          for (let i = 0; i < names.length; i++) keep((value as Bag)[names[i]!]);
        }
        for (let i = from, end = values; i < end; i++) visit(gathered[i]);
      }
    };
    visit(root);
    this.targets = found.slice(0, objects);
    this.shapes = shaped.slice(0, objects);
    this.values = gathered.slice(0, values);
    this.numbers = digits.slice(0, numbers);
  }

  restore(): void {
    const { targets, shapes, values, numbers } = this;
    let value = 0;
    let number = 0;
    const next = () => {
      const kept = values[value++];
      return kept === NUMBER ? numbers[number++] : kept;
    };
    for (let i = 0; i < targets.length; i++) {
      const shape = shapes[i]!;
      if (typeof shape === 'number') {
        const list = targets[i] as unknown[];
        list.length = shape;
        for (let k = 0; k < shape; k++) list[k] = next();
      } else for (const name of shape) (targets[i] as Bag)[name] = next();
    }
    for (const { target, values } of this.buffers) target.set(values);
  }
}

/** Where everybody was, for showing the way back between two snapshots. */
type Pose = readonly [vehicle: VehicleState, s: number, x: number, yaw: number, roll: number, pitch: number];

interface Moment {
  readonly snapshot: Snapshot;
  readonly poses: readonly Pose[];
  readonly camera: readonly [x: number, yaw: number, pull: number];
  readonly rules: unknown;
  readonly time: number;
}

/** Takes the player back in time while a key is held, and lets the race go on from there. */
export class Rewind {
  /** Not while a mode forbids it. */
  rules: Memory | null = null;
  active = false;
  private readonly moments: Moment[] = [];
  private steps = 0;
  /** Position in the list of moments, counting down. */
  private at = 0;

  constructor(private readonly sim: Simulation) {}

  clear(): void {
    this.moments.length = 0;
    this.steps = 0;
    this.active = false;
  }

  /** Seconds that can be taken back. */
  get available(): number {
    return (this.moments.length * EVERY) / 120;
  }

  /** After every step of a run. */
  record(): void {
    if (!this.rules || this.steps++ % EVERY !== 0) return;
    const { sim } = this;
    const { camera } = sim;
    const poses = [sim.player, ...sim.rivals, ...sim.traffic].map((v): Pose => [v, v.s, v.x, v.yaw, v.roll, v.pitch]);
    this.moments.push({ snapshot: new Snapshot(sim), poses, camera: [camera.x, camera.yaw, camera.pull], rules: this.rules.save(), time: sim.time });
    if (this.moments.length > KEPT) this.moments.shift();
  }

  /** Call instead of a simulation step. `on` while the player wants to go back. Returns whether time is running again. */
  step(on: boolean): boolean {
    if (!this.active) {
      if (!on || !this.rules || this.moments.length < 3) return true;
      this.active = true;
      this.at = this.moments.length - 1;
    }
    this.at = Math.max(0, this.at - PACE / EVERY);
    // After letting go it runs on to the next snapshot, from which driving can go on.
    if ((!on && Math.abs(this.at - Math.round(this.at)) <= PACE / EVERY) || (this.at === 0 && !on)) {
      this.resume(Math.round(this.at));
      return true;
    }
    this.show();
    return false;
  }

  private resume(index: number): void {
    const { snapshot, rules } = this.moments[index]!;
    snapshot.restore();
    this.rules?.load(rules);
    this.moments.length = index + 1;
    this.steps = 1;
    this.active = false;
  }

  private show(): void {
    const from = this.moments[Math.floor(this.at)]!;
    const to = this.moments[Math.min(this.moments.length - 1, Math.floor(this.at) + 1)]!;
    const t = this.at - Math.floor(this.at);
    const mix = (a: number, b: number) => a + (b - a) * t;
    from.poses.forEach(([vehicle, s, x, yaw, roll, pitch], i) => {
      const other = to.poses[i];
      const same = other && other[0] === vehicle && Math.abs(other[1] - s) < JUMP;
      const next: Pose = same ? other : from.poses[i]!;
      const place = mix(s, next[1]);
      const jumped = Math.abs(place - vehicle.s) > JUMP;
      Object.assign(vehicle, { prevS: jumped ? place : vehicle.s, prevX: jumped ? x : vehicle.x, prevYaw: jumped ? yaw : vehicle.yaw });
      Object.assign(vehicle, { s: place, x: mix(x, next[2]), yaw: mix(yaw, next[3]), roll: mix(roll, next[4]), pitch: mix(pitch, next[5]) });
    });
    // The cones are shown as they were at the moment on screen.
    this.sim.cones.back = this.sim.time - mix(from.time, to.time);
    const { camera } = this.sim;
    Object.assign(camera, { prevX: camera.x, prevYaw: camera.yaw, prevPull: camera.pull, prevShake: 0, shake: 0 });
    Object.assign(camera, { x: mix(from.camera[0], to.camera[0]), yaw: mix(from.camera[1], to.camera[1]), pull: mix(from.camera[2], to.camera[2]) });
  }
}
