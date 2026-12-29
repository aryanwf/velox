import { ConeKnocks } from '../core/cones';
import type { EventBus } from '../core/events';
import { gritShare, overLine } from '../core/motorway';
import { LAP_CAR, RACE_CLEARANCE, RacingLine } from '../core/racingLine';
import { Rng } from '../core/rng';
import type { Track } from '../core/track';
import type { GameMode, PlayerState, RivalState, SimState, SpeedFeel } from '../core/types';
import { DEFAULT_ASSISTS, type AssistLevels } from './car/aids';
import type { Build } from './career/performance';
import { FEWER_SUBSTEPS, type Car, type Surface } from './car/car';
import { mixGround, type CompoundId, type Patch } from './car/ground';
import { H7 } from './car/cars';
import { enginePower, type CarSpec } from './car/spec';
import type { Body, Contact } from './contact';
import type { Controls } from './controls';
import type { Obstacle } from './armRoom';
import { cornerSpeeds } from './cornerSpeeds';
import { lanesOf, type Lanes } from './lanes';
import { linesBeside, Pilot, type Route } from './pilot';
import { createPlayerState, createRivalState, Racer, type RivalOptions } from './racer';
import { Shoulder } from './shoulder';
import { FLAT } from './surface';
import { Traffic } from './traffic';
import type { TrafficCar } from './trafficCar';
import { TUNING } from './tuning';

const CRUISE = 56;
const NEAR_MISS_GAP = 1.1;
/** Metres over a solid line of the motorway from which driving earns nothing. */
const OFF_LANES = 0.5;
/** Time to extend a combo. */
export const COMBO_SECONDS = 4;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
/** A contact of broken cars is no contact: neither sound nor picture can take such numbers. */
const real = ({ s, x, impact, slide }: Contact, shock = 0) => Number.isFinite(s + x + impact + slide + shock);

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

const stillCamera = (): CameraMotion => ({ x: 0, yaw: 0, pull: 0, shake: 0, prevX: 0, prevYaw: 0, prevPull: 0, prevShake: 0 });

export interface Rival {
  readonly racer: Racer;
  readonly state: RivalState;
}

export interface RunOptions {
  /** Metres along the track, and across it; by default the start of the free drive. */
  s?: number;
  x?: number;
  /** Speed at the start, m/s. */
  speed?: number;
  /** Traffic cars; by default what the map has. */
  traffic?: number;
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
  /** While true, everybody waits for the start signal and traffic stands still. */
  held = false;
  replayPaused = false;
  readonly cones = new ConeKnocks();
  /** The player's car drives itself, as after the line of an online race. */
  selfDrive = false;
  readonly feel: SpeedFeel = { speed: 0, boost: 0, accel: 0 };
  readonly camera = stillCamera();
  readonly me: Racer;
  readonly street: Traffic;
  /** The drivers behind `rivals`, in the same order. */
  readonly field: Rival[] = [];
  readonly rivals: RivalState[] = [];
  /** The player's driving aids. May change while driving. */
  assists: AssistLevels = DEFAULT_ASSISTS;
  /** Fixes the speed along the road in m/s and passes through traffic, for comparing stills. */
  heldSpeed: number | null = null;

  private readonly lanes: Lanes;
  private readonly corners: (s: number, grip: number) => number;
  private readonly patch: Patch = { kind: 'asphalt', other: 'asphalt', share: 0 };
  private readonly ground = { friction: 1, peak: 1, shape: 1.42, drag: 0 };
  private roadGrip = 11.5;
  private fitted: CompoundId = 'street';
  private arrivals = 0;
  private ticks = 0;
  private jolt = 0;
  private raceLine: RacingLine | null = null;
  /** Filled anew in every step: the cars of the racers, and those with the traffic. */
  private readonly cars: Body[] = [];
  private readonly bodies: Body[] = [];
  private racers: Racer[] = [];
  private readonly shoulder: Shoulder;

  constructor(
    seed: number,
    private readonly bus: EventBus,
    private readonly road: Surface & { readonly track?: Track } = FLAT,
    /** Metres along the track. */
    private readonly start = 0,
  ) {
    this.lanes = lanesOf(road.track);
    this.shoulder = new Shoulder(road.track);
    this.corners = cornerSpeeds(road.track);
    const route: Route = { lanes: this.lanes, speed: this.corners };
    this.me = new Racer(this.player, new Pilot({ pace: CRUISE, caution: 0.65, skill: road.track?.map === 'snow' ? 0.45 : 0.62 }, route), this.lanes);
    this.street = new Traffic(bus, road.track, (s) => this.corners(s, this.roadGrip * 0.45));
    this.reset(seed);
  }

  get traffic(): TrafficCar[] {
    return this.street.cars;
  }

  /** Every car on the road that can be touched. */
  get everybody(): readonly Body[] {
    return [...this.racers.map((r) => r.car), ...this.traffic, ...this.shoulder.solid];
  }

  /** The same, with their heights, for cameras. Racing cars are all about as low as each other. */
  get obstacles(): readonly Obstacle[] {
    const standing = this.shoulder.solid.map((body) => ({ body, height: 4 }));
    return [...this.racers.map((r) => ({ body: r.car, height: 1.6 })), ...this.traffic.map((car) => ({ body: car, height: car.spec.height })), ...standing];
  }

  /** Whether something stands on the shoulder at a place, so that no camera goes there. */
  standsAt(s: number, x: number): boolean {
    return this.shoulder.stands(s, x);
  }

  get dynamics(): Car {
    return this.me.car;
  }

  reset(seed: number, options: RunOptions = {}): void {
    const s = options.s ?? this.start;
    const lanes = this.lanes(s);
    this.ticks = this.arrivals = 0;
    this.time = this.score = this.combo = this.nearMisses = this.crashes = this.comboTimer = 0;
    this.held = this.selfDrive = false;
    this.field.length = this.rivals.length = this.street.sirens.length = 0;
    this.cones.clear();
    this.racers = [this.me];
    this.me.pilot.finish = null;
    const map = this.road.track?.map;
    this.dynamics.aids.plain = map !== undefined && map !== 'city';
    this.dynamics.compound = this.compoundFor(this.dynamics.spec, this.fitted);
    this.player.s = s;
    this.measureGrip();
    this.me.place(s, options.x ?? lanes[Math.floor((lanes.length - 1) / 2)]!, options.speed ?? Math.min(CRUISE, this.corners(s, this.roadGrip * 0.6)));
    this.feel.accel = 0;
    this.updateFeel(0);
    this.jolt = 0;
    Object.assign(this.camera, stillCamera(), { x: this.player.x, prevX: this.player.x });
    this.street.reset(new Rng(seed).fork('traffic'), options.traffic ?? this.street.flow.cars, s);
    this.shoulder.gather([this.me.car]);
  }

  /** Puts another driver on the road. */
  addRival(options: RivalOptions, s: number, x: number, speed: number): Rival {
    const state = createRivalState(this.arrivals++, options);
    const route = this.routeFor(options);
    const racer = new Racer(state, new Pilot(options.style, route), this.lanes, options.spec);
    racer.car.compound = this.compoundFor(racer.car.spec, 'street');
    racer.car.substeps = FEWER_SUBSTEPS;
    racer.car.rival = true;
    racer.pilot.grip = this.gripOf(racer.car.spec, racer.car.compound, true);
    racer.place(s, x, speed);
    const rival = { racer, state };
    this.field.push(rival);
    this.rivals.push(state);
    // Ghosts and the cars of other players are only placed: nothing drives or touches them.
    if (options.kind !== 'ghost' && options.kind !== 'remote') this.racers.push(racer);
    if (options.kind === 'police') this.street.sirens.push(racer.car);
    return rival;
  }

  /** Takes a driver off the road, for example a patrol car that has lost sight. */
  retire(rival: Rival): void {
    const i = this.field.indexOf(rival);
    if (i < 0) return;
    this.field.splice(i, 1);
    this.rivals.splice(i, 1);
    this.racers = this.racers.filter((r) => r !== rival.racer);
    const siren = this.street.sirens.indexOf(rival.racer.car);
    if (siren >= 0) this.street.sirens.splice(siren, 1);
  }

  step(dt: number, input: Controls, autodrive: boolean, still = false): void {
    if (still || this.mode === 'paused') {
      for (const { racer } of this.field) racer.remember();
      this.me.remember();
      this.street.remember();
      this.rememberCamera();
      return;
    }
    this.time += dt;
    this.mend();
    if (this.ticks++ % 24 === 0) this.measureGrip();
    const { racers, cars, bodies, traffic } = this;
    cars.length = racers.length;
    for (let i = 0; i < racers.length; i++) cars[i] = racers[i]!.car;
    const standing = this.shoulder.gather(cars);
    // Nothing there is in anybody's lane: drivers only look for it once somebody is on the way out to it.
    const watch = standing.length > 0 && (this.shoulder.strayed(cars) || this.shoulder.strayed(traffic));
    const first = racers.length + traffic.length;
    bodies.length = first + (watch ? standing.length : 0);
    for (let i = 0; i < racers.length; i++) bodies[i] = cars[i]!;
    for (let i = 0; i < traffic.length; i++) bodies[racers.length + i] = traffic[i]!;
    for (let i = first; i < bodies.length; i++) bodies[i] = standing[i - first]!;
    this.movePlayer(dt, input, autodrive || this.selfDrive || this.mode === 'menu');
    for (const racer of racers) if (racer !== this.me) this.moveRival(dt, racer);
    if (this.held) this.street.remember();
    else {
      // Drivers of the traffic brake for what stands on the shoulder, should they ever get there.
      if (watch) for (let i = 0; i < standing.length; i++) cars[racers.length + i] = standing[i]!;
      this.street.step(dt, cars);
    }
    this.interact(dt);
    this.rubbing();
    this.street.contacts();
    this.standing();
    // What the contacts have broken, before anything is drawn or heard of it.
    this.mend();
    this.updateFeel(dt);
    this.moveCamera(dt);
  }

  /** See Racer.mend. Traffic needs none: it is moved by nothing but its own simple step and contacts with these. */
  private mend(): void {
    for (let i = 0; i < this.racers.length; i++) this.racers[i]!.mend();
  }

  /** The player's car stands where it is, and sets off from rest. */
  halt(): void {
    this.dynamics.reset();
    this.player.speed = 0;
    this.me.remember();
  }

  /** Finding it takes about a tenth of a second, so it is asked for once while the game loads. */
  opponentsLine(track: Track): RacingLine {
    return (this.raceLine ??= new RacingLine(track, { ...LAP_CAR, clearance: RACE_CLEARANCE }));
  }

  /** What a racer knows about the road: the shared racing line, driven with this car, these tyres and this courage. */
  private routeFor({ style, spec = H7 }: RivalOptions): Route {
    const { track } = this.road;
    if (!track) return { lanes: this.lanes, speed: this.corners };
    const grip = this.gripOf(spec, this.compoundFor(spec, 'street'), true);
    const lift = spec.aero.frontLift + spec.aero.rearLift;
    // Opponents keep further from the walls than the line drawn for the player, because nobody follows it exactly.
    const line = this.opponentsLine(track).for({
      grip: (grip / 9.81) * style.skill,
      power: (enginePower(spec) * 0.85) / spec.mass,
      brakes: grip * style.skill * 0.85,
      drag: spec.aero.drag / spec.mass,
      downforce: lift / (spec.mass * 9.81),
      clearance: RACE_CLEARANCE,
    });
    const closed = this.traffic.length === 0;
    return { lanes: closed ? linesBeside(line, 1.6) : this.lanes, speed: this.corners, line, closed };
  }

  /** The player's car with everything fitted. Takes effect at once. */
  fit({ spec, compound }: Build): void {
    this.fitted = compound;
    this.dynamics.fit(spec);
    this.dynamics.compound = this.compoundFor(spec, compound);
  }

  /** On snow every car has its own winter set, whatever is fitted for the road. */
  private compoundFor(spec: CarSpec, fitted: CompoundId): CompoundId {
    return this.road.track?.map === 'snow' ? spec.tyres.snow : fitted;
  }

  /** Sideways acceleration that the tyres can hold on this road, m/s². */
  private measureGrip(): void {
    this.road.under(0, this.player.s, 30, this.patch);
    this.roadGrip = this.gripOf(this.dynamics.spec, this.dynamics.compound);
    for (const racer of this.racers) racer.pilot.grip = this.gripOf(racer.car.spec, racer.car.compound, racer !== this.me);
  }

  /** The same for one car on the ground measured last. */
  private gripOf({ tyres }: CarSpec, compound: CompoundId, rival = false): number {
    mixGround(this.patch, compound, this.ground, rival);
    const better = (tyres.front + tyres.rear) / (H7.tyres.front + H7.tyres.rear) - 1;
    // In a bend only part of what the better tyres could do arrives: the car leans on two of them.
    return this.ground.friction * 11.5 * (1 + better * (better > 0 ? 0.25 : 1));
  }

  private updateFeel(dt: number): void {
    const { feel, player } = this;
    const top = this.road.track?.map === 'highway' ? TUNING.feelToFast : TUNING.feelTo;
    const t = clamp((Math.abs(player.speed) * 3.6 - TUNING.feelFrom) / (top - TUNING.feelFrom), 0, 1);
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
    const { track } = this.road;
    const stones = track ? gritShare(track, p.s, p.x, this.dynamics.halfWidth) * Math.min(1, Math.abs(p.speed) / 25) : 0;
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
    const rattle = 0.022 * stones * (Math.sin(p.s * 3.3) + 0.7 * Math.sin(p.s * 5.1 + 2));
    c.shake = TUNING.cameraShake * (buzz + knock + rattle);
  }

  private movePlayer(dt: number, input: Controls, auto: boolean): void {
    const { me } = this;
    me.remember();
    if (this.held) return this.wait(me, input);
    // Hits from other cars are milder on the player, half as much so where the car is left to the driver.
    me.car.soft = this.assists.steering === 'simulation' ? 0.5 : 1;
    let controls = input;
    if (auto) controls = me.pilot.drive(me.car, this.bodies);
    if (this.heldSpeed !== null) controls.brake = 0;
    me.draft(this.bodies, dt);
    const [hit, shock] = me.step(dt, controls, auto ? DEFAULT_ASSISTS : this.assists, this.road);
    if (this.heldSpeed !== null) this.player.speed = this.heldSpeed;
    this.felt(hit, shock);
  }

  /** On the grid the car stands on its brakes; the engine may be revved. */
  private wait({ state, car }: Racer, input: Controls): void {
    state.throttle += (input.throttle - state.throttle) * 0.08;
    state.rpm += ((0.13 + 0.75 * state.throttle) * state.redline - state.rpm) * 0.05;
    car.drivetrain.engine = (state.rpm * 2 * Math.PI) / 60;
    state.brake = 1;
  }

  private moveRival(dt: number, racer: Racer): void {
    racer.remember();
    if (this.held) return;
    const controls = racer.pilot.drive(racer.car, this.bodies);
    // Wedged against a wall or each other: after a moment they do what the player does with the reset key.
    const chasing = racer.pilot.quarry && this.time - racer.pinned > 1;
    racer.still = Math.abs(racer.state.speed) < 3 && !chasing && !racer.pilot.finished(racer.car) ? racer.still + dt : 0;
    controls.recover = racer.still > 2.5;
    racer.draft(this.bodies, dt);
    const [hit, shock] = racer.step(dt, controls, DEFAULT_ASSISTS, this.road);
    if (hit) this.shook(racer, hit, shock);
  }

  /** A contact of somebody other than the player. */
  private shook(racer: Racer, hit: Contact, shock: number): void {
    if (!real(hit, shock)) return;
    racer.feel(hit, shock);
    this.bus.emit('game:contact', { ...hit, player: false });
  }

  /** What a contact does to the player and the camera. `shock` is the player's change in velocity, m/s. */
  private felt(hit: Contact | null, shock: number): void {
    if (!hit || !real(hit, shock)) return;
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
    // Beside the lanes of the motorway there is no traffic, and nothing to earn.
    const off = this.road.track !== undefined && overLine(this.road.track, p.s, p.x, this.dynamics.halfWidth) > OFF_LANES;
    if (this.mode === 'playing' && !this.held && !off) this.score += Math.max(0, p.speed) * dt * (1 + this.combo * 0.25);
    for (const car of this.traffic) {
      if (this.heldSpeed === null) for (const racer of this.racers) this.touch(racer, car);
      const gap = Math.abs(car.x - p.x) - car.halfWidth - this.dynamics.halfWidth;
      if (!off && gap >= 0 && gap < NEAR_MISS_GAP && car.prevS >= p.prevS && car.s < p.s && !car.wrecked) {
        this.combo++;
        this.comboTimer = COMBO_SECONDS;
        this.nearMisses++;
        this.score += 100 * this.combo;
        this.street.startle(car, p.x);
        this.bus.emit('game:nearMiss', { trafficId: car.id, gap, combo: this.combo });
      }
    }
  }

  /** A racer against one traffic car. */
  private touch(racer: Racer, traffic: TrafficCar): void {
    const { car } = racer;
    if (Math.abs(car.s - traffic.s) > 24) return;
    const { speed, vx } = car;
    const hit = this.street.bump(car, traffic);
    if (!hit) return;
    this.bumped(racer, hit, Math.hypot(car.speed - speed, car.vx - vx));
  }

  /** A contact of one of the racers with another car. */
  private bumped(racer: Racer, hit: Contact, shock: number): void {
    if (racer === this.me) this.felt(hit, shock);
    else this.shook(racer, hit, shock);
  }

  /** Everybody against what stands on the shoulder. */
  private standing(): void {
    if (this.heldSpeed !== null || this.shoulder.near.length === 0) return;
    const { racers, traffic } = this;
    for (let i = 0; i < racers.length; i++) {
      const racer = racers[i]!;
      const { car } = racer;
      const { speed, vx } = car;
      const hit = this.shoulder.hit(car);
      if (!hit) continue;
      racer.pinned = this.time;
      // Whatever help was left over from a hit by another car ends here.
      if (hit.impact > 1) car.settling = 0;
      const shock = Math.hypot(car.speed - speed, car.vx - vx);
      if (racer === this.me) this.felt(hit, shock);
      else this.shook(racer, hit, shock);
    }
    for (let i = 0; i < traffic.length; i++) {
      const car = traffic[i]!;
      const { speed, vx } = car;
      const hit = this.shoulder.hit(car);
      if (!hit) continue;
      car.hurt(Math.hypot(car.speed - speed, car.vx - vx));
      this.bus.emit('game:contact', { ...hit, player: false });
    }
    for (let i = 0; i < racers.length; i++) this.knock(racers[i]!.car, racers[i] === this.me);
    for (let i = 0; i < traffic.length; i++) this.knock(traffic[i]!, false);
  }

  /** Whatever cone of the works a car is on goes flying. */
  private knock(car: Body, player: boolean): void {
    const knock = this.shoulder.knock(car, this.cones, this.time);
    if (!knock) return;
    if (player) this.jolt = Math.max(this.jolt, clamp(knock.impact / 200, 0.04, 0.25));
    this.bus.emit('game:cone', { ...knock, player });
  }

  /** Racers against each other. */
  private rubbing(): void {
    const { racers } = this;
    if (this.heldSpeed !== null) return;
    for (let i = 0; i < racers.length; i++) {
      for (let j = i + 1; j < racers.length; j++) {
        const a = racers[i]!;
        const b = racers[j]!;
        if (Math.abs(a.car.s - b.car.s) > 24) continue;
        const aSpeed = a.car.speed;
        const aVx = a.car.vx;
        const bSpeed = b.car.speed;
        const bVx = b.car.vx;
        const hit = this.street.touch(a.car, b.car);
        if (!hit) continue;
        this.bumped(a, hit, Math.hypot(a.car.speed - aSpeed, a.car.vx - aVx));
        this.bumped(b, hit, Math.hypot(b.car.speed - bSpeed, b.car.vx - bVx));
      }
    }
  }
}
