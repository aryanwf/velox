import { ROAD } from '../core/config';
import type { EventBus } from '../core/events';
import { Rng } from '../core/rng';
import type { GameMode, PlayerState, RivalState, SimState, SpeedFeel } from '../core/types';
import { collide, type Body, type Contact } from './contact';
import { neutral, type Controls } from './controls';
import { clamp, type CarSetup, type HeroDynamics, type Surroundings } from './dynamics';
import { Pilot } from './pilot';
import { createPlayerState, createRivalState, Racer, type RivalOptions } from './racer';
import { Traffic } from './traffic';
import type { TrafficCar } from './trafficCar';
import { TUNING } from './tuning';

const TRAFFIC_COUNT = 12;
const CRUISE = 56;
const NEAR_MISS_GAP = 1.1;
/** Time to extend a combo. */
export const COMBO_SECONDS = 4;
/** Beyond this distance from the player there is no traffic, so rivals are slowed as if there were. */
const TRAFFIC_AHEAD = 450;
const TRAFFIC_BEHIND = 90;
const THROUGH_TRAFFIC = 0.76;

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

export interface Rival {
  readonly racer: Racer;
  readonly state: RivalState;
}

export interface RunOptions {
  /** Speed at the start, m/s. */
  speed?: number;
  /** Seconds on the grid before anyone may go. */
  countdown?: number;
  traffic?: number;
}

const DRY: Surroundings = { puddleAt: () => 0, wet: 0 };
const PARKED = neutral();

/** 0..1 how fast this speed feels. See SpeedFeel. */
export function speedFeel(speed: number): number {
  const t = clamp((Math.abs(speed) * 3.6 - TUNING.feelFrom) / (TUNING.feelTo - TUNING.feelFrom), 0, 1);
  return t * t * (3 - 2 * t);
}

/** The whole game state, with no DOM or three.js, so it runs in tests and steps deterministically. */
export class Simulation implements SimState {
  time = 0;
  mode: GameMode = 'menu';
  readonly player: PlayerState = createPlayerState();
  score = 0;
  combo = 0;
  nearMisses = 0;
  crashes = 0;
  comboTimer = 0;
  /** Seconds until the start signal; 0 while driving. */
  startsIn = 0;
  readonly feel: SpeedFeel = { speed: 0, boost: 0, accel: 0 };
  readonly camera: CameraMotion = { x: 0, pull: 0, shake: 0, prevX: 0, prevPull: 0, prevShake: 0 };
  readonly me = new Racer(this.player, new Pilot({ pace: CRUISE, caution: 0.8 }));
  readonly street: Traffic;
  /** The drivers behind `rivals`, in the same order. */
  readonly field: Rival[] = [];
  readonly rivals: RivalState[] = [];

  /** Fixes the speed along the road in m/s and passes through traffic, for comparing stills. */
  heldSpeed: number | null = null;

  private jolt = 0;
  private bodies: Body[] = [];

  constructor(
    seed: number,
    private readonly bus: EventBus,
    /** `wet` may change while driving; everything else about the road is fixed by the seed. */
    private readonly road: Surroundings = DRY,
  ) {
    this.street = new Traffic(bus);
    this.reset(seed);
  }

  get traffic(): TrafficCar[] {
    return this.street.cars;
  }

  get dynamics(): HeroDynamics {
    return this.me.body;
  }

  /** What the player's upgrades do to the car. Takes effect at once. */
  set setup(setup: CarSetup) {
    this.me.body.setup = setup;
  }

  reset(seed: number, { speed = CRUISE, countdown = 0, traffic = TRAFFIC_COUNT }: RunOptions = {}): void {
    this.time = this.score = this.combo = this.nearMisses = this.crashes = this.comboTimer = 0;
    this.startsIn = countdown;
    this.me.place(0, ROAD.lanes[1]!, speed);
    this.feel.accel = 0;
    this.updateFeel(0);
    this.jolt = 0;
    Object.assign(this.camera, { x: 0, pull: 0, shake: 0, prevX: 0, prevPull: 0, prevShake: 0 });
    this.field.length = this.rivals.length = 0;
    this.street.reset(new Rng(seed).fork('traffic'), traffic, this.player.s);
  }

  /** Puts another driver on the road. */
  addRival(options: RivalOptions, s: number, x: number, speed: number): Rival {
    const state = createRivalState(this.field.length, options);
    const racer = new Racer(state, new Pilot(options.style), options.setup);
    racer.place(s, x, speed);
    const rival = { racer, state };
    this.field.push(rival);
    this.rivals.push(state);
    return rival;
  }

  step(dt: number, input: Controls, autodrive: boolean): void {
    if (this.mode === 'paused') {
      this.me.remember();
      for (const { racer } of this.field) racer.remember();
      this.street.remember();
      this.rememberCamera();
      return;
    }
    this.time += dt;
    const held = this.startsIn > 0;
    this.startsIn = Math.max(0, this.startsIn - dt);

    this.bodies = [this.me.body, ...this.field.filter((r) => r.state.kind !== 'ghost').map((r) => r.racer.body), ...this.traffic];
    this.movePlayer(dt, held ? { ...PARKED, steer: input.steer, throttle: 0 } : input, autodrive || this.mode === 'menu');
    for (const rival of this.field) this.moveRival(dt, rival, held);
    const racers = this.bodies.slice(0, this.bodies.length - this.traffic.length);
    this.street.step(dt, racers);
    this.interact(dt);
    this.rubbing();
    this.street.contacts();
    this.updateFeel(dt);
    this.moveCamera(dt);
  }

  private updateFeel(dt: number): void {
    const { feel, player } = this;
    feel.speed = speedFeel(player.speed);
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

  private movePlayer(dt: number, input: Controls, auto: boolean): void {
    const { me } = this;
    me.remember();
    let controls = input;
    if (auto && this.startsIn === 0) {
      controls = me.pilot.drive(me.body, this.bodies);
      if (this.heldSpeed !== null) controls.brake = 0;
    }
    me.draft(this.bodies, dt);
    const [hit, shock] = me.step(dt, controls, auto ? 1 : TUNING.assist, this.road, this.feel.speed);
    if (this.heldSpeed !== null) this.player.speed = this.heldSpeed;
    this.felt(hit, shock);
  }

  private moveRival(dt: number, { racer, state }: Rival, held: boolean): void {
    if (state.kind === 'ghost') return;
    racer.remember();
    if (held) return;
    const { pilot, body } = racer;
    const away = state.s - this.player.s;
    const lonely = state.kind === 'racer' && (away > TRAFFIC_AHEAD || away < -TRAFFIC_BEHIND);
    const controls = pilot.drive(body, this.bodies);
    if (lonely) {
      controls.boost = false;
      if (body.speed > pilot.style.pace * THROUGH_TRAFFIC) controls.throttle = 0;
    }
    racer.draft(this.bodies, dt);
    const [hit, shock] = racer.step(dt, controls, 1, this.road, speedFeel(body.speed));
    if (hit) {
      racer.feel(hit, shock);
      this.bus.emit('game:contact', { ...hit, player: false });
    }
  }

  /** What a contact does to the player and the camera. `shock` is the player's change in velocity, m/s. */
  private felt(hit: Contact | null, shock: number): void {
    if (!hit) return;
    this.bus.emit('game:contact', { ...hit, player: true });
    this.jolt = Math.max(this.jolt, clamp(shock / 10, 0, 1), hit.slide > 5 ? 0.06 : 0);
    if (!this.me.feel(hit, shock)) return;
    this.crashes++;
    this.combo = 0;
    this.bus.emit('game:crash', { impact: hit.impact, x: hit.x, s: hit.s });
  }

  private interact(dt: number): void {
    const p = this.player;
    this.comboTimer -= dt;
    if (this.comboTimer <= 0) this.combo = 0;
    if (this.mode === 'playing') this.score += Math.max(0, p.speed) * dt * (1 + this.combo * 0.25);
    for (const car of this.traffic) {
      for (const { racer, state } of this.field) {
        if (state.kind === 'ghost') continue;
        const { speed, vx } = racer.body;
        const hit = this.street.shocked(car, null, () => collide(racer.body, car));
        if (!hit) continue;
        racer.feel(hit, Math.hypot(racer.body.speed - speed, racer.body.vx - vx));
        this.bus.emit('game:contact', { ...hit, player: false });
      }
      const gap = Math.abs(car.x - p.x) - car.halfWidth - this.dynamics.halfWidth;
      const ds = car.s - p.s;
      if (this.heldSpeed === null && this.touch(car)) continue;
      if (gap >= 0 && gap < NEAR_MISS_GAP && car.prevS >= p.prevS && ds < 0 && !car.wrecked) {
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
    const { body } = this.me;
    const { speed, vx } = body;
    const hit = this.street.shocked(car, null, () => collide(body, car));
    if (!hit) return false;
    this.felt(hit, Math.hypot(body.speed - speed, body.vx - vx));
    return true;
  }

  /** Racers against each other. */
  private rubbing(): void {
    if (this.heldSpeed !== null) return;
    const all = [this.me, ...this.field.filter((r) => r.state.kind !== 'ghost').map((r) => r.racer)];
    for (let i = 0; i < all.length; i++) {
      for (let j = i + 1; j < all.length; j++) {
        const a = all[i]!;
        const b = all[j]!;
        const before = [a, b].map((r) => [r.body.speed, r.body.vx] as const);
        const hit = collide(a.body, b.body);
        if (!hit) continue;
        const shock = (r: Racer, k: number) => Math.hypot(r.body.speed - before[k]![0], r.body.vx - before[k]![1]);
        b.feel(hit, shock(b, 1));
        if (i === 0) this.felt(hit, shock(a, 0));
        else {
          a.feel(hit, shock(a, 0));
          this.bus.emit('game:contact', { ...hit, player: false });
        }
      }
    }
  }
}
