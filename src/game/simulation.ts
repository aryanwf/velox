import { ROAD } from '../core/config';
import type { EventBus } from '../core/events';
import { Rng } from '../core/rng';
import type { GameMode, PlayerState, SimState, SpeedFeel, VehicleState } from '../core/types';
import { HERO_SPEC, TRAFFIC_WEIGHTS } from '../core/vehicleSpecs';
import { neutral, type Controls } from './controls';
import { collide, hitBarriers, type Contact } from './contact';
import { clamp, HeroDynamics, type Surroundings } from './dynamics';
import { TrafficCar } from './trafficCar';
import { TUNING } from './tuning';

const TRAFFIC_COUNT = 13;
const SLOWEST_TRAFFIC = 24;
const SPAWN_AHEAD = 380;
const DESPAWN_BEHIND = 60;
const CRUISE = 56;
/** A car further ahead than this is out of sight in the haze and comes back into play. */
const LOST_AHEAD = 520;
/** Spacing between any two cars at spawn, so traffic never forms a wall across all lanes. */
const SPAWN_GAP = 22;
const NEAR_MISS_GAP = 1.1;
/** Time to extend a combo. */
export const COMBO_SECONDS = 4;

const vehicle = (): VehicleState => ({
  s: 0, x: 0, yaw: 0, prevS: 0, prevX: 0, prevYaw: 0, speed: 0, steer: 0, throttle: 0, brake: 0,
  roll: 0, pitch: 0, bob: 0,
});

const playerRest = () => ({ ...vehicle(), boost: 0, boostCharge: 1, thrust: 0, slip: 0, podSteer: 0, handbrake: false, damageFlash: 0, damage: 0 });

/** Chase camera motion. In the simulation, so that a stepped frame matches a live one. */
export interface CameraMotion {
  x: number;
  /** Metres further back than usual, from acceleration. */
  pull: number;
  shake: number;
  prevX: number;
  prevPull: number;
  prevShake: number;
}

const DAZED = neutral();
const DRY: Surroundings = { puddleAt: () => 0, wet: 0 };

/** The whole game state, with no DOM or three.js, so it runs in tests and steps deterministically. */
export class Simulation implements SimState {
  time = 0;
  mode: GameMode = 'menu';
  readonly player: PlayerState = { ...playerRest(), pods: HERO_SPEC.pods.map(() => ({ compression: 0, load: 1 })) };
  readonly traffic: TrafficCar[] = [];
  score = 0;
  combo = 0;
  nearMisses = 0;
  crashes = 0;
  readonly feel: SpeedFeel = { speed: 0, boost: 0, accel: 0 };
  readonly dynamics = new HeroDynamics(this.player);
  readonly camera: CameraMotion = { x: 0, pull: 0, shake: 0, prevX: 0, prevPull: 0, prevShake: 0 };

  /** Fixes the speed along the road in m/s and passes through traffic, for comparing stills. */
  heldSpeed: number | null = null;

  private jolt = 0;
  private recoverTimer = 0;
  /** Seconds until the driver can act again after a hard hit. */
  private stunned = 0;
  private rng = new Rng(1);
  comboTimer = 0;
  private targetLane = 1;
  private readonly auto = neutral();

  constructor(
    seed: number,
    private readonly bus: EventBus,
    /** `wet` may change while driving; everything else about the road is fixed by the seed. */
    private readonly road: Surroundings = DRY,
  ) {
    this.reset(seed);
  }

  reset(seed: number): void {
    this.rng = new Rng(seed).fork('traffic');
    this.time = this.score = this.combo = this.nearMisses = this.crashes = this.comboTimer = 0;
    this.targetLane = 1;
    Object.assign(this.player, playerRest(), { speed: CRUISE, x: ROAD.lanes[1]! });
    this.player.prevX = this.player.x;
    this.dynamics.reset();
    this.feel.accel = 0;
    this.updateFeel(0);
    this.jolt = this.recoverTimer = this.stunned = 0;
    Object.assign(this.camera, { x: 0, pull: 0, shake: 0, prevX: 0, prevPull: 0, prevShake: 0 });
    this.traffic.length = 0;
    for (let id = 0; id < TRAFFIC_COUNT; id++) {
      const car = new TrafficCar(id);
      this.traffic.push(car);
      // Nothing to hit in the first seconds.
      this.spawn(car, 110 + (id / TRAFFIC_COUNT) * (SPAWN_AHEAD - 40));
    }
  }

  step(dt: number, input: Controls, autodrive: boolean): void {
    if (this.mode === 'paused') {
      for (const v of [this.player, ...this.traffic]) this.remember(v);
      this.rememberCamera();
      return;
    }
    this.time += dt;
    const auto = autodrive || this.mode === 'menu';
    this.movePlayer(dt, auto ? this.drive() : input, auto ? 1 : TUNING.assist);
    this.moveTraffic(dt);
    this.interact(dt);
    this.pileUps();
    this.updateFeel(dt);
    this.moveCamera(dt);
  }

  private remember(v: VehicleState): void {
    v.prevS = v.s;
    v.prevX = v.x;
    v.prevYaw = v.yaw;
  }

  private updateFeel(dt: number): void {
    const { feel, player } = this;
    const t = clamp((Math.abs(player.speed) * 3.6 - TUNING.feelFrom) / (TUNING.feelTo - TUNING.feelFrom), 0, 1);
    feel.speed = t * t * (3 - 2 * t);
    feel.boost = player.boost;
    feel.accel += (clamp(this.dynamics.accel / 12, -1, 1) - feel.accel) * (1 - Math.exp(-dt * 6));
  }

  private rememberCamera(): void {
    const c = this.camera;
    c.prevX = c.x;
    c.prevPull = c.pull;
    c.prevShake = c.shake;
  }

  private moveCamera(dt: number): void {
    const c = this.camera;
    const p = this.player;
    this.rememberCamera();
    const follow = (rate: number) => 1 - Math.exp(-rate * dt);
    c.x += (p.x * 0.9 - c.x) * follow(TUNING.cameraLag);
    c.pull += (this.feel.accel * TUNING.cameraPull + this.feel.boost * TUNING.cameraSurge - c.pull) * follow(4);
    this.jolt *= Math.exp(-dt * 5);
    // Fixed wavelengths on the road, so the buzz rises in pitch with speed as well as in strength.
    const buzz = (0.009 * this.feel.speed + 0.006 * this.feel.boost) * (Math.sin(p.s * 0.83) + 0.6 * Math.sin(p.s * 1.37 + 1));
    const knock = 0.09 * this.jolt * (Math.sin(this.time * 71) + 0.6 * Math.sin(this.time * 113));
    c.shake = TUNING.cameraShake * (buzz + knock);
  }

  private movePlayer(dt: number, c: Controls, assist: number): void {
    const p = this.player;
    this.remember(p);
    p.damageFlash = Math.max(0, p.damageFlash - dt * 1.5);
    this.recoverTimer = Math.max(0, this.recoverTimer - dt);
    // Facing back down a one-way street there is nothing to do but start again.
    const lost = Math.abs(p.yaw) > 2 && Math.abs(this.dynamics.yawRate) < 0.6 && Math.abs(p.speed) < 6;
    if ((c.recover || lost) && this.recoverTimer === 0) this.recover();

    this.dynamics.strain = this.feel.speed;
    this.stunned = Math.max(0, this.stunned - dt);
    if (this.stunned > 0) this.dynamics.step(dt, DAZED, 0, this.road);
    else this.dynamics.step(dt, c, assist, this.road);
    if (this.heldSpeed !== null) p.speed = this.heldSpeed;
    const before = p.speed;
    const beforeX = this.dynamics.vx;
    this.felt(hitBarriers(this.dynamics), Math.hypot(p.speed - before, this.dynamics.vx - beforeX));
  }

  /** Straightens the car in the nearest lane, moving slowly. */
  private recover(): void {
    const p = this.player;
    this.recoverTimer = 1.5;
    const lane = ROAD.lanes.reduce((near, x) => (Math.abs(x - p.x) < Math.abs(near - p.x) ? x : near));
    Object.assign(p, playerRest(), { s: p.s, x: lane, speed: 12, boostCharge: p.boostCharge });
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

  private moveTraffic(dt: number): void {
    for (const car of this.traffic) {
      const ahead = car.s - this.player.s;
      if (ahead < -DESPAWN_BEHIND || ahead > LOST_AHEAD) this.spawn(car, this.player.s + SPAWN_AHEAD);
      car.remember();
      const cruise = SLOWEST_TRAFFIC + car.variant * 6;
      // Pulls away when tailgated, so two cars side by side cannot box the player in for long.
      const behind = car.s - this.player.s;
      const tailgated = behind > 0 && behind < 22 && Math.abs(car.x - this.player.x) < 2;
      let target = tailgated ? cruise + 16 : cruise;
      for (const other of this.traffic) {
        if (other === car || Math.abs(other.x - car.x) > (car.halfWidth + other.halfWidth) || other.s <= car.s) continue;
        const gap = other.s - car.s - (this.length(other) + this.length(car)) / 2;
        if (gap < 14) target = Math.min(target, other.speed * clamp(gap / 14, 0, 1));
      }
      const room = this.player.s - car.s - (HERO_SPEC.length + this.length(car)) / 2;
      if (room > -2 && room < 30 && Math.abs(car.x - this.player.x) < 2.3) {
        target = Math.min(target, Math.max(0, this.player.speed) * clamp(room / 10, 0, 1));
      }
      car.step(dt, clamp((target - car.speed) * 3, -9, 4), ROAD.lanes[car.lane]! + car.offset);
      this.report(hitBarriers(car));
    }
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
        this.bus.emit('game:nearMiss', { trafficId: car.id, gap, combo: this.combo });
      }
    }
  }

  /** The player against one car. */
  private touch(car: TrafficCar): boolean {
    const body = this.dynamics;
    const { speed, vx } = body;
    const carSpeed = car.speed;
    const carVx = car.vx;
    const hit = collide(body, car);
    if (!hit) return false;
    car.hurt(Math.hypot(car.speed - carSpeed, car.vx - carVx));
    this.felt(hit, Math.hypot(body.speed - speed, body.vx - vx));
    return true;
  }

  /** Traffic among itself; only a car that lost control can start it. */
  private pileUps(): void {
    const { traffic } = this;
    for (let i = 0; i < traffic.length; i++) {
      for (let j = i + 1; j < traffic.length; j++) {
        const a = traffic[i]!;
        const b = traffic[j]!;
        if (Math.abs(a.s - b.s) > 12) continue;
        const { speed: aS, vx: aX } = a;
        const { speed: bS, vx: bX } = b;
        const hit = collide(a, b);
        if (!hit) continue;
        a.hurt(Math.hypot(a.speed - aS, a.vx - aX));
        b.hurt(Math.hypot(b.speed - bS, b.vx - bX));
        this.report(hit);
      }
    }
  }

  private report(hit: Contact | null): void {
    if (hit) this.bus.emit('game:contact', { ...hit, player: false });
  }

  private length(car: TrafficCar): number {
    return car.spec.length;
  }

  /** Free distance ahead of the player in a lane; 0 when something is alongside. */
  private clearance(lane: number): number {
    let free = 200;
    for (const car of this.traffic) {
      if (Math.abs(car.x - ROAD.lanes[lane]!) > 2.4) continue;
      const ds = car.s - this.player.s;
      const reach = (this.length(car) + HERO_SPEC.length) / 2;
      if (ds < -reach - 2) continue;
      free = Math.min(free, Math.max(0, ds - reach));
    }
    return free;
  }

  private drive(): Controls {
    const p = this.player;
    const here = this.clearance(this.targetLane);
    if (here < 150) {
      let best = here + 20;
      let choice = this.targetLane;
      const current = ROAD.lanes.reduce((near, x, i) => (Math.abs(x - p.x) < Math.abs(ROAD.lanes[near]! - p.x) ? i : near), 0);
      for (let lane = 0; lane < ROAD.lanes.length; lane++) {
        // Crossing two lanes needs the middle one free as well.
        const crossing = Math.abs(lane - current) === 2 ? this.clearance(1) * 2.5 : 200;
        const free = Math.min(this.clearance(lane), crossing);
        if (free > best) {
          best = free;
          choice = lane;
        }
      }
      this.targetLane = choice;
    }
    const c = this.auto;
    c.steer = clamp((ROAD.lanes[this.targetLane]! - p.x) * 0.3, -1, 1);
    const ahead = this.clearance(this.targetLane);
    const wanted = Math.min(CRUISE, SLOWEST_TRAFFIC + ahead * 1.1);
    c.throttle = clamp((wanted - p.speed) * 0.4 + 0.3, 0, 1);
    c.brake = this.heldSpeed === null ? clamp((p.speed - wanted - 1) * 0.15, 0, 1) : 0;
    return c;
  }

  private spawn(car: TrafficCar, around: number): void {
    const { rng } = this;
    let roll = rng.range(0, TRAFFIC_WEIGHTS.reduce((a, b) => a + b, 0));
    car.type = Math.max(0, TRAFFIC_WEIGHTS.findIndex((w) => (roll -= w) < 0));
    car.variant = rng.next();
    car.lane = rng.int(ROAD.lanes.length);
    let s = around + rng.range(0, 40);
    const blocked = () =>
      this.traffic.some((o) => o !== car && Math.abs(o.s - s) < SPAWN_GAP);
    while (blocked()) s += SPAWN_GAP / 2;
    car.place(s, ROAD.lanes[car.lane]!, SLOWEST_TRAFFIC + car.variant * 6);
  }
}
