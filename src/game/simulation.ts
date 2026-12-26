import { ROAD } from '../core/config';
import type { EventBus } from '../core/events';
import { Rng } from '../core/rng';
import type { GameMode, PlayerState, SimState, TrafficCarState, VehicleState } from '../core/types';
import { HERO_SPEC, TRAFFIC_SPECS, TRAFFIC_WEIGHTS } from '../core/vehicleSpecs';
import { neutral, type Controls } from './controls';

const TRAFFIC_COUNT = 13;
const SLOWEST_TRAFFIC = 29;
const SPAWN_AHEAD = 380;
const DESPAWN_BEHIND = 60;
const CRUISE = 56;
const TOP_SPEED = 64;
const BOOST_SPEED = 78;
const MAX_ROLL = 0.087;
/** Spacing between any two cars at spawn, so traffic never forms a wall across all lanes. */
const SPAWN_GAP = 22;
const NEAR_MISS_GAP = 1.1;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

const vehicle = (): VehicleState => ({
  s: 0, x: 0, yaw: 0, prevS: 0, prevX: 0, prevYaw: 0, speed: 0, steer: 0, throttle: 0, brake: 0,
  roll: 0, pitch: 0, bob: 0,
});

const playerRest = () => ({ ...vehicle(), boost: 0, boostCharge: 1, thrust: 0, slip: 0, podSteer: 0, handbrake: false, damageFlash: 0 });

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

  private rng = new Rng(1);
  private comboTimer = 0;
  private targetLane = 1;
  private readonly auto = neutral();

  constructor(
    seed: number,
    private readonly bus: EventBus,
  ) {
    this.reset(seed);
  }

  reset(seed: number): void {
    this.rng = new Rng(seed).fork('traffic');
    this.time = this.score = this.combo = this.nearMisses = this.crashes = this.comboTimer = 0;
    this.targetLane = 1;
    Object.assign(this.player, playerRest(), { speed: CRUISE, x: ROAD.lanes[1]! });
    this.player.prevX = this.player.x;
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
      return;
    }
    this.time += dt;
    const controls = autodrive || this.mode === 'menu' ? this.drive() : input;
    this.movePlayer(dt, controls);
    this.moveTraffic(dt);
    this.interact(dt);
  }

  private remember(v: VehicleState): void {
    v.prevS = v.s;
    v.prevX = v.x;
    v.prevYaw = v.yaw;
  }

  private movePlayer(dt: number, c: Controls): void {
    const p = this.player;
    this.remember(p);
    p.steer += (c.steer - p.steer) * Math.min(1, dt * 7);
    p.throttle = c.throttle;
    p.brake = c.brake;
    p.boost += ((c.boost ? 1 : 0) - p.boost) * Math.min(1, dt * 4);
    p.damageFlash = Math.max(0, p.damageFlash - dt * 1.5);

    const top = TOP_SPEED + (BOOST_SPEED - TOP_SPEED) * p.boost;
    const drive = c.throttle * (14 + 10 * p.boost) * (1 - p.speed / top);
    p.speed = clamp(p.speed + (drive - c.brake * 26 - (c.throttle ? 0 : 1.5)) * dt, 0, BOOST_SPEED);

    const lateral = p.steer * Math.min(11, p.speed * 0.5);
    p.yaw = -Math.atan2(lateral, Math.max(12, p.speed));
    p.s += p.speed * dt;
    p.roll = p.steer * MAX_ROLL;
    p.bob = 0.025 * Math.sin(this.time * 2.1) + 0.012 * Math.sin(this.time * 5.3);
    const limit = ROAD.halfWidth - HERO_SPEC.width / 2;
    p.x = clamp(p.x + lateral * dt, -limit, limit);
  }

  private moveTraffic(dt: number): void {
    for (const car of this.traffic) {
      if (car.s < this.player.s - DESPAWN_BEHIND) this.spawn(car, this.player.s + SPAWN_AHEAD);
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
      if (gap < 0 && Math.abs(ds) < reach) {
        const impact = Math.abs(p.speed - car.speed);
        const side = Math.sign(p.x - car.x) || 1;
        // The shallower overlap tells a rear-end hit from a side-swipe; only the first may move the player back.
        if (ds > 0 && reach - ds < -gap) {
          p.speed = Math.min(p.speed, car.speed * 0.8);
          p.s = Math.min(p.s, car.s - reach);
          car.speed += impact * 0.3;
        }
        car.x -= side * 0.3;
        if (impact > 4 && p.damageFlash < 0.4) {
          p.damageFlash = 1;
          this.crashes++;
          this.combo = 0;
          this.bus.emit('game:crash', { impact, x: (p.x + car.x) / 2, s: (p.s + car.s) / 2 });
        }
      } else if (gap >= 0 && gap < NEAR_MISS_GAP && car.prevS >= p.prevS && ds < 0) {
        this.combo++;
        this.comboTimer = 4;
        this.nearMisses++;
        this.score += 100 * this.combo;
        this.bus.emit('game:nearMiss', { trafficId: car.id, gap, combo: this.combo });
      }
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
    c.brake = clamp((p.speed - wanted - 1) * 0.15, 0, 1);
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
