import type { PlayerState, RivalKind, RivalState, VehicleState } from '../core/types';
import { defaultVehicleConfig, type VehicleConfig } from '../core/vehicleConfig';
import { HERO_SPEC } from '../core/vehicleSpecs';
import { DEFAULT_ASSISTS, type AssistLevels } from './car/aids';
import { Car, type Surface } from './car/car';
import { H7 } from './car/cars';
import type { CarSpec } from './car/spec';
import { hitBarriers, type Body, type Contact } from './contact';
import { neutral, type Controls } from './controls';
import { nearestLane, type Lanes } from './lanes';
import { Pilot, type PilotStyle } from './pilot';

/** Seconds after touching a wall during which the player's extra turning stays off. */
const WALL_MEMORY = 1;
const DAZED = neutral();
/** Nobody at the wheel. */
const UNAIDED: AssistLevels = { ...DEFAULT_ASSISTS, stability: false, steering: 'simulation' };
/** Slipstream: how far behind another car it reaches, and the share of air drag it takes away at the bumper. */
const TOW_REACH = 45;
const TOW_SHARE = 0.4;
/** Share of the daze that a soft car's driver is spared after a hit from another car. */
const STUN_SPARED = 0.5;
/** Cars whose state has been reported as broken. Kept out of the fields, which rewind would take back. */
const reported = new WeakSet<Racer>();

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const vehicle = (): VehicleState => ({
  s: 0, x: 0, yaw: 0, prevS: 0, prevX: 0, prevYaw: 0, speed: 0, steer: 0, throttle: 0, brake: 0,
  roll: 0, pitch: 0, bob: 0,
});

const atRest = () => ({
  ...vehicle(), boost: 0, boostCharge: 0, rpm: 0, redline: 1, gear: 1, thrust: 0, slip: 0, podSteer: 0, handbrake: false,
  damageFlash: 0, damage: 0,
});

export const createPlayerState = (): PlayerState => ({
  ...atRest(),
  hits: [0, 0, 0, 0, 0, 0],
  pods: HERO_SPEC.pods.map(() => ({ compression: 0, load: 1 })),
  wheels: [0, 1, 2, 3].map(() => ({ steer: 0, spin: 0, travel: 0, camber: 0, slip: 0, load: 1, brakeHeat: 0 })),
});

export interface RivalOptions {
  name: string;
  kind: RivalKind;
  style: PilotStyle;
  spec?: CarSpec;
  config?: VehicleConfig;
}

export function createRivalState(id: number, { name, kind, config }: RivalOptions): RivalState {
  return {
    ...createPlayerState(), id: 1000 + id, name, kind, config: config ?? defaultVehicleConfig(),
    type: 0, variant: (id * 0.37 + 0.1) % 1, lane: 1, indicator: 0, wrecked: false,
  };
}

/** Adds a hit to the parts of the body around the point of contact. Order as in PlayerState.hits. */
export function bruise(hits: number[], car: Pick<Body, 's' | 'x' | 'yaw' | 'halfLength' | 'halfWidth'>, at: Pick<Contact, 's' | 'x'>, amount: number): void {
  const sin = Math.sin(car.yaw);
  const cos = Math.cos(car.yaw);
  const ds = at.s - car.s;
  const dx = at.x - car.x;
  const ahead = clamp((ds * cos - dx * sin) / car.halfLength, -1, 1);
  const right = clamp((ds * sin + dx * cos) / car.halfWidth, -1, 1);
  const front = clamp((ahead - 0.45) / 0.35, 0, 1);
  const rear = clamp((-ahead - 0.45) / 0.35, 0, 1);
  // A hit in the middle counts for both sides in full.
  const sides = [Math.min(1, 1 - right), Math.min(1, 1 + right)];
  [front, 1 - front - rear, rear].forEach((share, part) => {
    sides.forEach((side, i) => {
      const zone = part * 2 + i;
      hits[zone] = Math.min(1, hits[zone]! + amount * share * side);
    });
  });
}

/** One racing car and its driver's fate: the player, an opponent or the police. All of them obey the same physics. */
export class Racer {
  readonly car: Car;
  /** Seconds it has not got anywhere. */
  still = 0;
  /** Simulation time at which it last touched something on the shoulder. */
  pinned = -Infinity;
  /** How often the car has been put back on the road. */
  resets = 0;
  /** Seconds until the driver can act again after a hard hit. */
  private stunned = 0;
  /** 0..1 share of the slipstream it is in. */
  private tow = 0;
  private recoverTimer = 0;
  /** Where the car was when its state was last made of numbers. */
  private goodS = 0;
  private goodX = 0;

  constructor(
    readonly state: PlayerState,
    readonly pilot: Pilot,
    private readonly lanes: Lanes,
    spec: CarSpec = H7,
  ) {
    this.car = new Car(state, spec);
  }

  place(s: number, x: number, speed: number): void {
    Object.assign(this.state, atRest(), { s, x, speed });
    this.state.hits?.fill(0);
    this.stunned = this.recoverTimer = this.tow = this.resets = 0;
    this.pinned = -Infinity;
    this.goodS = s;
    this.goodX = x;
    this.car.airShare = 1;
    this.car.reset();
    this.car.renewTyres();
    this.remember();
    this.pilot.reset(s, x);
  }

  remember(): void {
    const { state } = this;
    state.prevS = state.s;
    state.prevX = state.x;
    state.prevYaw = state.yaw;
  }

  /** Air pushed aside by the car ahead, whoever drives it. */
  draft(others: readonly Body[], dt: number): void {
    const { car } = this;
    let tow = 0;
    if (car.speed > 25) {
      for (const o of others) {
        const ahead = o.s - car.s;
        if (o === car || ahead < 0 || ahead > TOW_REACH + 12 || o.speed < 15) continue;
        const gap = ahead - o.halfLength - car.halfLength;
        const aside = Math.abs(o.x - car.x);
        if (gap > TOW_REACH || aside > 1.8) continue;
        tow = Math.max(tow, (1 - Math.max(0, gap) / TOW_REACH) * (1 - aside / 2.4) * Math.min(1.3, o.halfWidth));
      }
    }
    this.tow += (Math.min(1, tow) - this.tow) * (1 - Math.exp(-dt * 3));
    car.airShare = 1 - TOW_SHARE * this.tow;
  }

  /** Returns the contact with the barriers, and the shock it gave. */
  step(dt: number, controls: Controls, assists: AssistLevels, road: Surface): [hit: Contact | null, shock: number] {
    const { state: p, car } = this;
    p.damageFlash = Math.max(0, p.damageFlash - dt * 1.5);
    this.recoverTimer = Math.max(0, this.recoverTimer - dt);
    // Facing back down a one-way street there is nothing to do but start again.
    const lost = Math.abs(p.yaw) > 2 && Math.abs(car.yawRate) < 0.6 && Math.abs(p.speed) < 6;
    if ((controls.recover || lost) && this.recoverTimer === 0) this.recover();

    this.stunned = Math.max(0, this.stunned - dt);
    // Dazed by another car, a soft car keeps its aids: hands off the wheel, they straighten it.
    if (this.stunned > 0) car.step(dt, DAZED, car.settling > 0 ? assists : UNAIDED, road);
    else car.step(dt, controls, assists, road);
    // Before the barriers, the sound and the next step's look at the road meet it.
    if (this.mend()) return [null, 0];
    const { speed, vx } = car;
    const hit = hitBarriers(car, road.barrier ? (s, side) => road.barrier!(s, side) : undefined);
    if (hit) car.aids.wall = WALL_MEMORY;
    return [hit, hit ? Math.hypot(car.speed - speed, car.vx - vx) : 0];
  }

  /**
   * A fault in the physics must not stop the game: a car whose state is no longer finite is put back where it last was,
   * as by the reset key. Returns whether it was. Asked at every step, so it builds nothing while all is well.
   */
  mend(): boolean {
    const { state: p, car } = this;
    const { omega } = car;
    // One sum, which anything that is not finite spoils.
    const sum = p.s + p.x + p.yaw + p.speed + p.roll + p.pitch + p.bob + p.damage + car.vx + car.yawRate + car.drivetrain.engine + omega[0] + omega[1] + omega[2] + omega[3];
    if (Number.isFinite(sum)) {
      this.goodS = p.s;
      this.goodX = p.x;
      return false;
    }
    this.report();
    p.s = this.goodS;
    p.x = this.goodX;
    if (!Number.isFinite(p.damage)) p.damage = 0;
    p.hits?.forEach((hit, i, hits) => Number.isFinite(hit) || (hits[i] = 0));
    p.exhaustFlame = 0;
    this.stunned = this.tow = 0;
    car.airShare = 1;
    car.renewTyres();
    this.recover();
    this.pilot.reset(p.s, p.x);
    return true;
  }

  /** Says once what was broken, so that the fault gets known. */
  private report(): void {
    if (reported.has(this)) return;
    reported.add(this);
    const { state: p, car } = this;
    const values = {
      s: p.s, x: p.x, yaw: p.yaw, speed: p.speed, roll: p.roll, pitch: p.pitch, bob: p.bob, damage: p.damage,
      vx: car.vx, yawRate: car.yawRate, engine: car.drivetrain.engine, wheel0: car.omega[0], wheel1: car.omega[1], wheel2: car.omega[2], wheel3: car.omega[3],
    };
    const broken = Object.entries(values).filter(([, value]) => !Number.isFinite(value)).map(([name, value]) => `${name} ${value}`);
    const { id, kind, name } = p as Partial<RivalState>;
    const who = id === undefined ? 'the player' : `${kind} ${id} (${name})`;
    console.error(`Put a car back on the road, as its state was not finite: ${who}, ${car.spec.name}, gear ${car.drivetrain.gear}; ${broken.join(', ')}.`);
  }

  /** What a contact does to the car and its driver. Returns whether it counts as a new crash. */
  feel(hit: Contact, shock: number): boolean {
    const p = this.state;
    if (hit.impact < 3.5) return false;
    p.damage = Math.min(1, p.damage + (shock / 34) ** 1.5);
    if (p.hits) bruise(p.hits, this.car, hit, (shock / 17) ** 1.2);
    const spared = this.car.settling > 0 ? STUN_SPARED * this.car.soft : 0;
    if (shock > 8) this.stunned = Math.max(this.stunned, clamp(shock * 0.05, 0, 1.4) * (1 - spared));
    if (p.damageFlash >= 0.4) return false;
    p.damageFlash = clamp(0.4 + shock / 14, 0, 1);
    return true;
  }

  /** Straightens the car in the nearest lane, moving slowly. */
  private recover(): void {
    const p = this.state;
    this.recoverTimer = 1.5;
    this.resets++;
    const lanes = this.lanes(p.s);
    const { s, damage } = p;
    Object.assign(p, atRest(), { s, x: lanes[nearestLane(lanes, p.x)]!, speed: 8, damage });
    this.car.reset();
    this.remember();
  }
}
