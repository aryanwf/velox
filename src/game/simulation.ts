import type { EventBus } from '../core/events';
import { Rng } from '../core/rng';
import type { Track } from '../core/track';
import type { GameMode, PlayerState, SimState, SpeedFeel, VehicleState } from '../core/types';
import { HERO_SPEC } from '../core/vehicleSpecs';
import { neutral, type Controls } from './controls';
import { hitBarriers, type Contact } from './contact';
import { DEFAULT_ASSISTS, type AssistLevels } from './car/aids';
import { Car, type Surface } from './car/car';
import { mixGround, type Patch } from './car/ground';
import { FLAT } from './surface';
import { cornerSpeeds } from './cornerSpeeds';
import { lanesOf, nearestLane, type Lanes } from './lanes';
import { Pilot } from './pilot';
import { Traffic } from './traffic';
import type { TrafficCar } from './trafficCar';
import { TUNING } from './tuning';

const CRUISE = 56;
/** Metres ahead at which the grip of the road is read. */
const HERE = [0] as const;
const ICE_AHEAD = [0, 12, 25, 40] as const;
const NEAR_MISS_GAP = 1.1;
/** Time to extend a combo. */
export const COMBO_SECONDS = 4;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const vehicle = (): VehicleState => ({
  s: 0, x: 0, yaw: 0, prevS: 0, prevX: 0, prevYaw: 0, speed: 0, steer: 0, throttle: 0, brake: 0,
  roll: 0, pitch: 0, bob: 0,
});

const playerRest = () => ({ ...vehicle(), boost: 0, boostCharge: 0, rpm: 0, redline: 1, gear: 1, thrust: 0, slip: 0, podSteer: 0, handbrake: false, damageFlash: 0, damage: 0 });

/** Chase camera motion. In the simulation, so that a stepped frame matches a live one. */
export interface CameraMotion {
  x: number;
  /** Metres further back than usual, from acceleration. */
  pull: number;
  shake: number;
  /** Radians, + looks left. */
  yaw: number;
  prevYaw: number;
  prevX: number;
  prevPull: number;
  prevShake: number;
}

const DAZED = neutral();
/** Nobody at the wheel. */
const UNAIDED: AssistLevels = { ...DEFAULT_ASSISTS, stability: false, steering: 'simulation' };

const stillCamera = (): CameraMotion => ({ x: 0, yaw: 0, pull: 0, shake: 0, prevX: 0, prevYaw: 0, prevPull: 0, prevShake: 0 });

/** The whole game state, with no DOM or three.js, so it runs in tests and steps deterministically. */
export class Simulation implements SimState {
  time = 0;
  mode: GameMode = 'menu';
  readonly player: PlayerState = {
    ...playerRest(),
    pods: HERO_SPEC.pods.map(() => ({ compression: 0, load: 1 })),
    wheels: [0, 1, 2, 3].map(() => ({ steer: 0, spin: 0, travel: 0, camber: 0, slip: 0, load: 1, brakeHeat: 0 })),
  };
  score = 0;
  combo = 0;
  nearMisses = 0;
  crashes = 0;
  readonly feel: SpeedFeel = { speed: 0, boost: 0, accel: 0 };
  readonly dynamics = new Car(this.player);
  readonly camera = stillCamera();
  /** The player's driving aids. May change while driving. */
  assists: AssistLevels = DEFAULT_ASSISTS;

  /** Fixes the speed along the road in m/s and passes through traffic, for comparing stills. */
  heldSpeed: number | null = null;

  private readonly patch: Patch = { kind: 'asphalt', other: 'asphalt', share: 0 };
  private readonly ground = { friction: 1, peak: 1, shape: 1.42, drag: 0 };
  private ticks = 0;
  private roadGrip = 11.5;
  private readonly corners: (s: number, grip: number) => number;
  private jolt = 0;
  private recoverTimer = 0;
  /** Seconds until the driver can act again after a hard hit. */
  private stunned = 0;
  comboTimer = 0;
  private readonly pilot: Pilot;
  private readonly lanes: Lanes;
  readonly street: Traffic;

  constructor(
    seed: number,
    private readonly bus: EventBus,
    private readonly road: Surface & { readonly track?: Track } = FLAT,
    /** Metres along the track. */
    private readonly start = 0,
  ) {
    this.lanes = lanesOf(road.track);
    this.corners = cornerSpeeds(road.track);
    this.pilot = new Pilot({ pace: CRUISE, caution: 0.65 }, this.lanes);
    this.street = new Traffic(bus, road.track, (s) => this.cornerSpeed(s, 0.45));
    this.reset(seed);
  }

  get traffic(): TrafficCar[] {
    return this.street.cars;
  }

  reset(seed: number): void {
    this.ticks = 0;
    this.time = this.score = this.combo = this.nearMisses = this.crashes = this.comboTimer = 0;
    const lanes = this.lanes(this.start);
    this.dynamics.compound = this.road.track?.map === 'snow' ? 'studded' : 'street';
    this.player.s = this.start;
    this.measureGrip();
    Object.assign(this.player, playerRest(), { speed: Math.min(CRUISE, this.cornerSpeed(this.start, 0.6)), x: lanes[Math.floor((lanes.length - 1) / 2)]!, s: this.start, prevS: this.start });
    this.player.prevX = this.player.x;
    this.dynamics.reset();
    this.dynamics.renewTyres();
    this.feel.accel = 0;
    this.updateFeel(0);
    this.jolt = this.recoverTimer = this.stunned = 0;
    Object.assign(this.camera, stillCamera());
    this.pilot.reset(this.player.s, this.player.x);
    this.street.reset(new Rng(seed).fork('traffic'), this.street.flow.cars, this.player.s);
  }

  step(dt: number, input: Controls, autodrive: boolean, still = false): void {
    if (still || this.mode === 'paused') {
      this.remember(this.player);
      this.street.remember();
      this.rememberCamera();
      return;
    }
    this.time += dt;
    if (this.ticks++ % 24 === 0) this.measureGrip();
    const auto = autodrive || this.mode === 'menu';
    if (auto) this.pilot.style.pace = Math.min(CRUISE, this.cornerSpeed(this.player.s, this.road.track?.map === 'snow' ? 0.38 : 0.62));
    this.movePlayer(dt, auto ? this.pilot.drive(this.dynamics, this.traffic) : input, auto ? DEFAULT_ASSISTS : this.assists);
    this.street.step(dt, [this.dynamics]);
    this.interact(dt);
    this.street.contacts();
    this.updateFeel(dt);
    this.moveCamera(dt);
  }

  /**
   * Fastest speed from which a driver can still brake for every bend ahead, m/s. `skill` is the share of the
   * tyres' grip on this road that the driver dares to use.
   */
  private cornerSpeed(s: number, skill: number): number {
    return this.corners(s, this.roadGrip * skill);
  }

  /** Sideways acceleration that the tyres can hold on this road, m/s². */
  private measureGrip(): void {
    // On snow the worst of what comes next counts, because ice is seen before it is reached.
    let friction = Infinity;
    for (const ahead of this.road.track?.map === 'snow' ? ICE_AHEAD : HERE) {
      this.road.under(ahead === 0 ? 0 : this.player.x, this.player.s + ahead, 30, this.patch);
      mixGround(this.patch, this.dynamics.compound, this.ground);
      friction = Math.min(friction, this.ground.friction);
    }
    this.roadGrip = this.pilot.grip = friction * 11.5;
  }

  private remember(v: VehicleState): void {
    v.prevS = v.s;
    v.prevX = v.x;
    v.prevYaw = v.yaw;
  }

  private updateFeel(dt: number): void {
    const { feel, player } = this;
    const t = clamp((Math.abs(player.speed) * 3.6 - TUNING.feelFrom) / ((this.road.track?.map === 'highway' ? TUNING.feelToFast : TUNING.feelTo) - TUNING.feelFrom), 0, 1);
    // Steps stay clear up to the end of the range.
    feel.speed = t ** 1.3;
    feel.boost = player.boost;
    feel.accel += (clamp(this.dynamics.accel / 10, -1, 1) - feel.accel) * (1 - Math.exp(-dt * 6));
  }

  private rememberCamera(): void {
    const c = this.camera;
    c.prevX = c.x;
    c.prevYaw = c.yaw;
    c.prevPull = c.pull;
    c.prevShake = c.shake;
  }

  private moveCamera(dt: number): void {
    const c = this.camera;
    const p = this.player;
    this.rememberCamera();
    const follow = (rate: number) => 1 - Math.exp(-rate * dt);
    // Looks between where the nose points and where the car is going, so that a slide shows without losing the road.
    const going = Math.abs(p.speed) > 3 ? Math.atan2(-this.dynamics.vx, Math.abs(p.speed)) : p.yaw;
    const look = clamp(p.yaw * 0.35 + going * 0.65, -1.2, 1.2) * TUNING.cameraTurn;
    c.yaw += (look - c.yaw) * follow(5);
    c.x += (p.x - c.x) * follow(TUNING.cameraLag);
    c.pull += (this.feel.accel * TUNING.cameraPull - c.pull) * follow(4);
    this.jolt *= Math.exp(-dt * 5);
    // Fixed wavelengths on the road, so the buzz rises in pitch with speed as well as in strength.
    const buzz = 0.008 * this.feel.speed * (Math.sin(p.s * 0.83) + 0.6 * Math.sin(p.s * 1.37 + 1));
    const knock = 0.09 * this.jolt * (Math.sin(this.time * 71) + 0.6 * Math.sin(this.time * 113));
    c.shake = TUNING.cameraShake * (buzz + knock);
  }

  private movePlayer(dt: number, c: Controls, assists: AssistLevels): void {
    const p = this.player;
    this.remember(p);
    p.damageFlash = Math.max(0, p.damageFlash - dt * 1.5);
    this.recoverTimer = Math.max(0, this.recoverTimer - dt);
    // Facing back down a one-way street there is nothing to do but start again.
    const lost = Math.abs(p.yaw) > 2 && Math.abs(this.dynamics.yawRate) < 0.6 && Math.abs(p.speed) < 6;
    if ((c.recover || lost) && this.recoverTimer === 0) this.recover();

    if (this.heldSpeed !== null) c.brake = 0;
    this.stunned = Math.max(0, this.stunned - dt);
    if (this.stunned > 0) this.dynamics.step(dt, DAZED, UNAIDED, this.road);
    else this.dynamics.step(dt, c, assists, this.road);
    if (this.heldSpeed !== null) p.speed = this.heldSpeed;
    const before = p.speed;
    const beforeX = this.dynamics.vx;
    this.felt(hitBarriers(this.dynamics, this.road.barrier ? (s, side) => this.road.barrier!(s, side) : undefined), Math.hypot(p.speed - before, this.dynamics.vx - beforeX));
  }

  /** Straightens the car in the nearest lane, moving slowly. */
  private recover(): void {
    const p = this.player;
    this.recoverTimer = 1.5;
    const lanes = this.lanes(p.s);
    const lane = lanes[nearestLane(lanes, p.x)]!;
    Object.assign(p, playerRest(), { s: p.s, x: lane, speed: 8, damage: p.damage });
    this.dynamics.reset();
    this.remember(p);
  }

  /** What a contact does to the player and the camera. `shock` is the player's change in velocity, m/s. */
  private felt(hit: Contact | null, shock: number): void {
    if (!hit) return;
    const p = this.player;
    this.bus.emit('game:contact', { ...hit, player: true });
    this.jolt = Math.max(this.jolt, clamp(shock / 10, 0, 1), hit.slide > 5 ? 0.06 : 0);
    if (hit.impact < 3.5) return;
    p.damage = Math.min(1, p.damage + (shock / 34) ** 1.5);
    if (shock > 8) this.stunned = Math.max(this.stunned, clamp(shock * 0.05, 0, 1.4));
    if (p.damageFlash >= 0.4) return;
    p.damageFlash = clamp(0.4 + shock / 14, 0, 1);
    this.crashes++;
    this.combo = 0;
    this.bus.emit('game:crash', { impact: hit.impact, x: hit.x, s: hit.s });
  }

  private interact(dt: number): void {
    const p = this.player;
    this.comboTimer -= dt;
    if (this.comboTimer <= 0) this.combo = 0;
    if (this.mode === 'playing') this.score += p.speed * dt * (1 + this.combo * 0.25);
    for (const car of this.traffic) {
      const gap = Math.abs(car.x - p.x) - car.halfWidth - this.dynamics.halfWidth;
      const ds = car.s - p.s;
      if (this.heldSpeed === null && this.touch(car)) continue;
      if (gap >= 0 && gap < NEAR_MISS_GAP && car.prevS >= p.prevS && ds < 0) {
        this.combo++;
        this.comboTimer = COMBO_SECONDS;
        this.nearMisses++;
        this.score += 100 * this.combo;
        this.street.startle(car, p.x);
        this.bus.emit('game:nearMiss', { trafficId: car.id, gap, combo: this.combo });
      }
    }
  }

  /** The player against one car. */
  private touch(car: TrafficCar): boolean {
    const body = this.dynamics;
    const { speed, vx } = body;
    const hit = this.street.shocked(car, null, () => this.street.touch(body, car));
    if (!hit) return false;
    this.felt(hit, Math.hypot(body.speed - speed, body.vx - vx));
    return true;
  }
}
