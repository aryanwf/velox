import { ROAD } from '../core/config';
import type { EventBus } from '../core/events';
import { Rng } from '../core/rng';
import type { GameMode, PlayerState, SimState, SpeedFeel, TrafficCarState, VehicleState } from '../core/types';
import { HERO_SPEC, TRAFFIC_SPECS, TRAFFIC_WEIGHTS } from '../core/vehicleSpecs';
import { neutral, type Controls } from './controls';
import { clamp, HeroDynamics, type Surroundings } from './dynamics';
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

const vehicle = (): VehicleState => ({
  s: 0, x: 0, yaw: 0, prevS: 0, prevX: 0, prevYaw: 0, speed: 0, steer: 0, throttle: 0, brake: 0,
  roll: 0, pitch: 0, bob: 0,
});

const playerRest = () => ({ ...vehicle(), boost: 0, boostCharge: 1, thrust: 0, slip: 0, podSteer: 0, handbrake: false, damageFlash: 0 });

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

const DRY: Surroundings = { puddleAt: () => 0, wet: 0 };

/** The whole game state, with no DOM or three.js, so it runs in tests and steps deterministically. */
export class Simulation implements SimState {
  time = 0;
  mode: GameMode = 'menu';
  readonly player: PlayerState = { ...playerRest(), pods: HERO_SPEC.pods.map(() => ({ compression: 0, load: 1 })) };
  readonly traffic: TrafficCarState[] = [];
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
  private rng = new Rng(1);
  private comboTimer = 0;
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
    this.jolt = this.recoverTimer = 0;
    Object.assign(this.camera, { x: 0, pull: 0, shake: 0, prevX: 0, prevPull: 0, prevShake: 0 });
    this.traffic.length = 0;
    for (let id = 0; id < TRAFFIC_COUNT; id++) {
      const car: TrafficCarState = { ...vehicle(), id, type: 0, variant: 0, lane: 0 };
      this.traffic.push(car);
      this.spawn(car, 30 + (id / TRAFFIC_COUNT) * SPAWN_AHEAD);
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
    this.dynamics.step(dt, c, assist, this.road);
    if (this.heldSpeed !== null) p.speed = this.heldSpeed;
    const impact = this.dynamics.hitBarriers();
    if (impact > 0.8) this.jolt = Math.max(this.jolt, clamp(impact / 12, 0, 1));
    if (impact > 4) this.crash(impact, p.x + Math.sign(p.x), p.s);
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

  private crash(impact: number, x: number, s: number): void {
    const p = this.player;
    this.jolt = Math.max(this.jolt, clamp(impact / 15, 0, 1));
    if (p.damageFlash >= 0.4) return;
    p.damageFlash = clamp(0.4 + impact / 20, 0, 1);
    this.crashes++;
    this.combo = 0;
    this.bus.emit('game:crash', { impact, x, s });
  }

  private moveTraffic(dt: number): void {
    for (const car of this.traffic) {
      const ahead = car.s - this.player.s;
      if (ahead < -DESPAWN_BEHIND || ahead > LOST_AHEAD) this.spawn(car, this.player.s + SPAWN_AHEAD);
      this.remember(car);
      const cruise = SLOWEST_TRAFFIC + car.variant * 6;
      // Pulls away when tailgated, so two cars side by side cannot box the player in for long.
      const behind = car.s - this.player.s;
      const tailgated = behind > 0 && behind < 22 && Math.abs(car.x - this.player.x) < 2;
      let target = tailgated ? cruise + 16 : cruise;
      for (const other of this.traffic) {
        if (other === car || other.lane !== car.lane || other.s <= car.s) continue;
        const gap = other.s - car.s - (this.length(other) + this.length(car)) / 2;
        if (gap < 14) target = Math.min(target, other.speed * clamp(gap / 14, 0, 1));
      }
      const room = this.player.s - car.s - (HERO_SPEC.length + this.length(car)) / 2;
      if (room > -2 && room < 30 && Math.abs(car.x - this.player.x) < 2.3) {
        target = Math.min(target, Math.max(0, this.player.speed) * clamp(room / 10, 0, 1));
      }
      car.brake = target < car.speed - 0.5 ? 1 : 0;
      car.speed += clamp(target - car.speed, -9 * dt, 6 * dt);
      car.s += car.speed * dt;
      const laneX = ROAD.lanes[car.lane]!;
      car.x += (laneX - car.x) * Math.min(1, dt * 1.5);
    }
  }

  private interact(dt: number): void {
    const p = this.player;
    this.comboTimer -= dt;
    if (this.comboTimer <= 0) this.combo = 0;
    if (this.mode === 'playing') this.score += p.speed * dt * (1 + this.combo * 0.25);
    for (const car of this.traffic) {
      const spec = TRAFFIC_SPECS[car.type]!;
      const gap = Math.abs(car.x - p.x) - (spec.width + HERO_SPEC.width) / 2;
      const reach = (spec.length + HERO_SPEC.length) / 2;
      const ds = car.s - p.s;
      if (this.heldSpeed === null && gap < 0 && Math.abs(ds) < reach) {
        this.collide(car, reach - Math.abs(ds), -gap);
      } else if (gap >= 0 && gap < NEAR_MISS_GAP && car.prevS >= p.prevS && ds < 0) {
        this.combo++;
        this.comboTimer = 4;
        this.nearMisses++;
        this.score += 100 * this.combo;
        this.bus.emit('game:nearMiss', { trafficId: car.id, gap, combo: this.combo });
      }
    }
  }

  /** Exchanges momentum along the shallower overlap, which tells a rear-end hit from a side-swipe. */
  private collide(car: TrafficCarState, overlapS: number, overlapX: number): void {
    const p = this.player;
    const body = this.dynamics;
    const { mass } = TRAFFIC_SPECS[car.type]!;
    const endOn = overlapS < overlapX;
    const nS = endOn ? Math.sign(p.s - car.s) || -1 : 0;
    const nX = endOn ? 0 : Math.sign(p.x - car.x) || 1;
    // Contact point as seen from the player: the middle of the overlap on the side that touches.
    const atS = endOn ? (-nS * HERO_SPEC.length) / 2 : clamp((car.s - p.s) / 2, -HERO_SPEC.length / 2, HERO_SPEC.length / 2);
    const atX = endOn ? clamp((car.x - p.x) / 2, -1, 1) : (-nX * HERO_SPEC.width) / 2;
    const closing = -((p.speed + body.yawRate * atX - car.speed) * nS + (body.vx - body.yawRate * atS) * nX);
    if (closing > 0) {
      const push = (1.25 * closing) / (body.inverseMass(nS, nX, atS, atX) + 1 / mass);
      const rub = endOn ? 0 : clamp((car.speed - p.speed) * 200, -0.2 * push, 0.2 * push);
      body.push(nS * push + rub, nX * push, atS, atX);
      car.speed = Math.max(0, car.speed - (nS * push + rub) / mass);
      this.jolt = Math.max(this.jolt, clamp(closing / 15, 0, 1));
      if (closing > 3) this.crash(closing, (p.x + car.x) / 2, (p.s + car.s) / 2);
    }
    const share = mass / (mass + TUNING.mass);
    // The impulse has already stopped the closing, so the rest may separate over a few steps without a visible jump.
    if (endOn) {
      const apart = Math.min(overlapS, 0.25);
      p.s += nS * apart * share;
      car.s -= nS * apart * (1 - share);
    } else {
      const apart = Math.min(overlapX, 0.12);
      p.x += nX * apart * share;
      car.x -= nX * apart * (1 - share);
    }
  }

  private length(car: TrafficCarState): number {
    return TRAFFIC_SPECS[car.type]!.length;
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

  private spawn(car: TrafficCarState, around: number): void {
    const { rng } = this;
    let roll = rng.range(0, TRAFFIC_WEIGHTS.reduce((a, b) => a + b, 0));
    car.type = Math.max(0, TRAFFIC_WEIGHTS.findIndex((w) => (roll -= w) < 0));
    car.variant = rng.next();
    car.lane = rng.int(ROAD.lanes.length);
    car.s = around + rng.range(0, 40);
    const blocked = () =>
      this.traffic.some((o) => o !== car && Math.abs(o.s - car.s) < SPAWN_GAP);
    while (blocked()) car.s += SPAWN_GAP / 2;
    car.x = ROAD.lanes[car.lane]!;
    car.speed = SLOWEST_TRAFFIC + car.variant * 6;
    car.yaw = car.brake = 0;
    this.remember(car);
  }
}
