import { besideMedian } from '../../core/motorway';
import type { PlayerState, WheelState } from '../../core/types';
import type { Body } from '../contact';
import type { Controls } from '../controls';
import { TUNING } from '../tuning';
import { Aids, type AssistLevels } from './aids';
import { Drivetrain, type Wheels } from './drivetrain';
import { H7 } from './cars';
import { mixGround, onGrit, type CompoundId, type Patch } from './ground';
import { SETTLE_TIME, settledTurn } from './settle';
import type { CarSpec } from './spec';
import { Tyre, WORKING_HEAT } from './tyre';

const G = 9.81;
/** Wheels, suspension and drivetrain run this many times per simulation step: 480 Hz. */
const SUBSTEPS = 4;
/** Enough for cars whose driver is a computer. */
export const FEWER_SUBSTEPS = 2;
const REVERSE_LIMIT = 14;
/** Turn rate that only a car sent spinning by a hit reaches, rad/s. */
const SPINNING = 4;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * Working space for one step, so that the hundreds of steps of every second leave nothing behind. All cars share it,
 * as they step one after another and nothing in it is needed afterwards. Per wheel: its place ahead of and beside the
 * middle, the height of the ground there, and how far its spring was pressed in before; per axle: the load at rest.
 */
const AHEAD = new Float64Array(4);
const ASIDE = new Float64Array(4);
const HEIGHTS = new Float64Array(4);
const BEFORE = new Float64Array(4);
const REST = new Float64Array(2);

/** Of the ground under the four wheels. */
const mean = (grounds: readonly Readonly<Record<'friction' | 'peak' | 'shape', number>>[], key: 'friction' | 'peak' | 'shape') =>
  (grounds[0]![key] + grounds[1]![key] + grounds[2]![key] + grounds[3]![key]) / 4;

/** Torque that a driven wheel can put down beside what its tyre needs for the corner. */
const hold = (tyre: Tyre, radius: number) => Math.sqrt(Math.max(0, tyre.limit ** 2 - tyre.right ** 2)) * radius;

/**
 * What the car needs to know about the ground, in road coordinates: `s` along the road and `x` across, + right.
 * The car model itself knows nothing about lanes or bends.
 */
export interface Surface {
  /** Asked once per wheel and step: writes what lies there and returns its height. `speed` in m/s matters in standing water. */
  under(x: number, s: number, speed: number, out: Patch): number;
  /** Curvature of the road, 1/m, + bends right. The car drives straight on; the road turns away under it. */
  curvature(s: number): number;
  /** Metres climbed per metre driven. */
  slope?(s: number): number;
  /** Metres fallen per metre to the right, beside the road included. */
  bank?(s: number, x: number): number;
  /** Curvature of the slope, 1/m: + in a dip, - over a crest, where the car gets light and may take off. */
  dip?(s: number): number;
  /** Where the barrier stands on one side: -1 left, 1 right. */
  barrier?(s: number, side: -1 | 1): number;
  /** 0..1, how far a car of this half width stands in loose grit. */
  loose?(x: number, s: number, halfWidth: number): number;
}

/** A car on four wheels. Forces come only from the tyres, the air and gravity. */
export class Car implements Body {
  /** Velocity across the road, m/s, + is right. The velocity along it is player.speed. */
  vx = 0;
  /** + turns the nose left. */
  yawRate = 0;
  /** Acceleration in the last step along the nose and to its right, m/s². */
  accel = 0;
  lateral = 0;
  /** Share of the air drag that is left in someone's slipstream. */
  airShare = 1;
  /** See Body. Only the player's car is soft. */
  soft = 0;
  /** Seconds left of finding its feet after a hit from another car. */
  settling = 0;
  readonly drivetrain: Drivetrain;
  readonly aids = new Aids();
  substeps = SUBSTEPS;
  readonly tyres: readonly Tyre[] = [new Tyre(), new Tyre(), new Tyre(), new Tyre()];
  compound: CompoundId = 'street';
  /** Driven against the player: see mixGround. */
  rival = false;
  private readonly grounds = [0, 1, 2, 3].map(() => ({ friction: 1, peak: 1, shape: 1.42, drag: 0, water: false }));
  private readonly patch: Patch = { kind: 'asphalt', other: 'asphalt', share: 0 };
  /** Turning speed of each wheel, rad/s. */
  readonly omega: Wheels = [0, 0, 0, 0];
  private readonly load: Wheels = [0, 0, 0, 0];
  private readonly squeeze: Wheels = [0, 0, 0, 0];
  private lastThrottle = 0;
  private heaveRate = 0;
  private rollRate = 0;
  private pitchRate = 0;
  /** Tyre forces of the last substep, for the body's lean and dive. */
  private forward = 0;
  private right = 0;

  constructor(
    readonly state: PlayerState,
    public spec: CarSpec = H7,
  ) {
    this.drivetrain = new Drivetrain(spec);
  }

  get s(): number {
    return this.state.s;
  }
  set s(v: number) {
    this.state.s = v;
  }
  get x(): number {
    return this.state.x;
  }
  set x(v: number) {
    this.state.x = v;
  }
  get yaw(): number {
    return this.state.yaw;
  }
  set yaw(v: number) {
    this.state.yaw = v;
  }
  get speed(): number {
    return this.state.speed;
  }
  set speed(v: number) {
    this.state.speed = v;
  }
  get halfLength(): number {
    return this.spec.halfLength;
  }
  get halfWidth(): number {
    return this.spec.halfWidth;
  }
  get mass(): number {
    return this.spec.mass;
  }
  get inertia(): number {
    return this.spec.yawInertia * TUNING.yawInertia;
  }

  reset(): void {
    this.forward = this.right = this.vx = this.yawRate = this.accel = this.lateral = this.heaveRate = this.rollRate = this.pitchRate = this.settling = 0;
    const p = this.state;
    this.omega.forEach((_, i) => (this.omega[i] = p.speed / this.spec.radius[i < 2 ? 0 : 1]));
    this.squeeze.fill(0);
    this.tyres.forEach((t) => t.reset());
    this.drivetrain.reset(p.speed);
    this.aids.reset();
    p.wheels.forEach((w) => Object.assign(w, { spin: 0, steer: 0, travel: 0, camber: 0, slip: 0, load: 1, brakeHeat: 0 }));
    this.report();
  }

  /** Share of full throttle that the driven tyres can put down now, beside what they need for the corner. */
  private launch(): number {
    const { spec, tyres, drivetrain } = this;
    const push = drivetrain.torque(drivetrain.rpm) * Math.abs(drivetrain.ratio);
    if (push <= 0) return 1;
    const [frontRadius, rearRadius] = spec.radius;
    const front = spec.drive.front > 0 ? (hold(tyres[0]!, frontRadius) + hold(tyres[1]!, frontRadius)) / spec.drive.front : Infinity;
    const rear = spec.drive.front < 1 ? (hold(tyres[2]!, rearRadius) + hold(tyres[3]!, rearRadius)) / (1 - spec.drive.front) : Infinity;
    return Math.min(front, rear) / push;
  }

  knock(forward: number, right: number): void {
    this.pitchRate = clamp(this.pitchRate + (forward * 0.1) / this.spec.pitchInertia, -1.5, 1.5);
    this.rollRate = clamp(this.rollRate - (right * 0.12) / this.spec.rollInertia, -2, 2);
  }

  jarred(): void {
    if (this.soft > 0) this.settling = SETTLE_TIME;
  }

  step(dt: number, input: Controls, assists: AssistLevels, ground: Surface): void {
    const { spec, state: p, drivetrain, aids, omega } = this;
    const { toFront, toRear, track, tyres: tyre, radius } = spec;
    const sin0 = Math.sin(p.yaw);
    const cos0 = Math.cos(p.yaw);
    /** Speed along the nose and to its right. */
    let u = p.speed * cos0 - this.vx * sin0;
    let w = p.speed * sin0 + this.vx * cos0;

    const { grounds, patch } = this;
    for (let i = 0; i < 4; i++) {
      const f = i < 2 ? toFront : -toRear;
      const r = i % 2 === 0 ? -track[i < 2 ? 0 : 1] : track[i < 2 ? 0 : 1];
      AHEAD[i] = f;
      ASIDE[i] = r;
      HEIGHTS[i] = ground.under(p.x + r * cos0 - f * sin0, p.s + r * sin0 + f * cos0, Math.abs(u), patch);
      mixGround(patch, this.compound, grounds[i]!, this.rival);
      grounds[i]!.water = patch.kind === 'wetAsphalt' || patch.kind === 'puddle';
    }
    const power = onGrit(grounds, ground.loose?.(p.x, p.s, spec.halfWidth) ?? 0, u, besideMedian(p.x));
    const slope = ground.slope?.(p.s) ?? 0;
    const bank = ground.bank?.(p.s, p.x) ?? 0;
    // Over a crest the road falls away under the car; in a dip it presses.
    const gravity = G + (ground.dip?.(p.s) ?? 0) * p.speed * p.speed;
    const pullForward = G * (-slope * cos0 - bank * sin0);
    const pullRight = G * (bank * cos0 - slope * sin0);

    const order = aids.drive(dt, input, assists, {
      spec, u, w, yaw: p.yaw, yawRate: this.yawRate, across: this.vx, grip: mean(grounds, 'friction') * TUNING.grip * ((tyre.front + tyre.rear) / 2),
      peak: mean(grounds, 'peak'), shape: mean(grounds, 'shape'), // Drivers look ahead: the wheels turn a moment before the bend.
      bend: ground.curvature(p.s + Math.max(0, u) * 0.18) + (input.curve ?? 0),
      gear: drivetrain.gear, tyres: this.tyres, heat: p.wheels, launch: this.launch(),
    });
    if (order.gear !== null) drivetrain.change(order.gear);
    else if (assists.automatic) drivetrain.automatic(dt, u, order.throttle, order.brake, this.tyres[2]!.rho > 2 || Math.abs(w) > 4);

    const share = spec.mass * G * 0.5;
    REST[0] = (share * toRear) / (toFront + toRear);
    REST[1] = (share * toFront) / (toFront + toRear);
    const h = dt / this.substeps;
    let sumForward = 0;
    let sumRight = 0;
    /** How far the car has turned within this step. */
    let turned = 0;
    if (this.settling > 0) {
      this.yawRate = settledTurn(this.yawRate, dt, this.settling, this.soft, p.yaw, u, w, ground.curvature(p.s), this.grounds[0]!.friction);
      this.settling = Math.max(0, this.settling - dt);
    }
    const steerSin = Math.sin(order.angle);
    const steerCos = Math.cos(order.angle);

    for (let n = 0; n < this.substeps; n++) {
      this.suspend(h, u, gravity);
      let forward = 0;
      let right = 0;
      let turn = 0;
      for (let i = 0; i < 4; i++) {
        const front = i < 2;
        const f = AHEAD[i]!;
        const r = ASIDE[i]!;
        const vf = u + this.yawRate * r;
        const vr = w - this.yawRate * f;
        const sd = front ? steerSin : 0;
        const cd = front ? steerCos : 1;
        const along = vf * cd + vr * sd;
        const across = vr * cd - vf * sd;
        const t = this.tyres[i]!;
        const friction = grounds[i]!.friction * t.condition(WORKING_HEAT[this.compound]) * TUNING.grip * (front ? tyre.front : tyre.rear * TUNING.rearGrip);
        t.update(h, tyre, along, across, omega[i]! * radius[front ? 0 : 1], this.load[i]!, REST[front ? 0 : 1]!, friction, grounds[i]!);
        const rolling = (tyre.rolling + grounds[i]!.drag) * this.load[i]! * clamp(along, -1, 1);
        const tf = t.forward - rolling;
        const bodyForward = tf * cd - t.right * sd;
        const bodyRight = tf * sd + t.right * cd;
        forward += bodyForward;
        right += bodyRight;
        turn += r * bodyForward - f * bodyRight;
        omega[i]! -= (h * t.forward * radius[front ? 0 : 1]) / spec.wheelInertia;
      }
      drivetrain.step(h, omega, order.throttle * power);
      for (let i = 0; i < 4; i++) {
        const most = (h * order.brakes[i]!) / spec.wheelInertia;
        omega[i] = Math.abs(omega[i]!) <= most ? 0 : omega[i]! - Math.sign(omega[i]!) * most;
      }
      this.forward = forward;
      this.right = right;
      sumForward += forward;
      sumRight += right;
      const drag = spec.aero.drag * TUNING.drag * this.airShare;
      // The car turns under its own velocity. Added as a straight step, that turn lengthens the velocity every time,
      // which in a fast spin piles up to any speed at all: there the velocity is turned as it is.
      const spinning = Math.abs(this.yawRate) > SPINNING;
      const turning = spinning ? 0 : this.yawRate;
      const du = (forward - drag * u * Math.abs(u)) / spec.mass + pullForward - w * turning;
      const dw = (right - drag * 3 * w * Math.abs(w)) / spec.mass + pullRight + u * turning;
      u += du * h;
      w += dw * h;
      if (spinning) {
        const sine = Math.sin(this.yawRate * h);
        const cosine = Math.cos(this.yawRate * h);
        const before = u;
        u = before * cosine - w * sine;
        w = w * cosine + before * sine;
      }
      this.yawRate += (turn / this.inertia + order.yaw) * h;
      turned += this.yawRate * h;
    }
    this.accel = sumForward / this.substeps / spec.mass;
    this.lateral = sumRight / this.substeps / spec.mass;

    // From the car's own directions to road coordinates. A bend to the right shortens the way on its inner side.
    // Speeds along the nose belong to the heading at the end of the step, so the heading has to be there first.
    p.yaw += turned;
    const sin = Math.sin(p.yaw);
    const cos = Math.cos(p.yaw);
    p.speed = u * cos + w * sin;
    this.vx = w * cos - u * sin;
    const bend = ground.curvature(p.s);
    const along = p.speed / Math.max(0.2, 1 - bend * p.x);
    p.s += along * dt;
    p.x += this.vx * dt;
    p.yaw += bend * along * dt;
    if (bend !== 0) {
      // The road's directions have turned under the car; its velocity has not.
      const away = bend * along * dt;
      const speed = p.speed;
      p.speed = speed * Math.cos(away) + this.vx * Math.sin(away);
      this.vx = this.vx * Math.cos(away) - speed * Math.sin(away);
    }

    p.steer = order.steer;
    p.throttle = order.throttle;
    p.brake = order.brake;
    p.handbrake = input.handbrake;
    p.podSteer = order.angle;
    p.slip = Math.abs(u) + Math.abs(w) < 2 ? 0 : Math.atan2(w, Math.abs(u));
    for (let i = 0; i < 4; i++) {
      const wheel = p.wheels[i] as WheelState;
      wheel.spin += omega[i]! * dt;
      wheel.steer = i < 2 ? order.angle : 0;
      wheel.travel = this.squeeze[i]!;
      wheel.load = this.load[i]! / REST[i < 2 ? 0 : 1]!;
      const tread = Math.abs(omega[i]!) * radius[i < 2 ? 0 : 1];
      wheel.slip = wheel.load <= 0 || Math.abs(u) + tread < 1.5 ? 0 : clamp((this.tyres[i]!.rho - 0.9) / 2.2, 0, 1);
      const t = this.tyres[i]!;
      const across = w - this.yawRate * AHEAD[i]!;
      t.age(dt, Math.hypot(tread - Math.abs(u), across - Math.tan(wheel.steer) * u), Math.abs(u), this.load[i]!, grounds[i]!.water || grounds[i]!.friction < 0.95);
      // Discs glow after a hard stop from high speed and cool within seconds.
      const work = (order.brakes[i]! * Math.abs(omega[i]!)) / 260_000;
      wheel.brakeHeat = clamp(wheel.brakeHeat + (work - wheel.brakeHeat * 0.35) * dt, 0, 1);
      const pod = p.pods[i];
      if (pod) {
        pod.compression = wheel.travel;
        pod.load = wheel.load;
      }
    }
    p.reversing = drivetrain.gear < 0;
    const pops = drivetrain.shifting > 0 || (this.lastThrottle > 0.6 && p.throttle < 0.2 && p.rpm > p.redline * 0.55);
    p.exhaustFlame = pops ? 1 : Math.max(0, (p.exhaustFlame ?? 0) - dt * 6);
    this.lastThrottle = p.throttle;
    this.report();
  }

  /** Another engine, other springs: from now on it is this car. */
  fit(spec: CarSpec): void {
    this.spec = spec;
    this.drivetrain.spec = spec;
  }

  /** New, warm tyres for the start of a run. */
  renewTyres(): void {
    for (const tyre of this.tyres) tyre.renew();
  }

  /** Reversing is a gear like any other, up to a jogging pace. */
  get tooFastBackwards(): boolean {
    return this.drivetrain.gear < 0 && this.speed < -REVERSE_LIMIT;
  }

  private report(): void {
    const { state: p, drivetrain, spec } = this;
    p.rpm = drivetrain.rpm;
    p.redline = spec.engine.redline;
    p.gear = drivetrain.shifting > 0 ? 0 : drivetrain.gear;
    p.thrust = p.throttle;
  }

  /** Springs, dampers, anti-roll bars and air press the wheels onto the road and move the body. */
  private suspend(dt: number, u: number, gravity: number): void {
    const { spec, state: p, load, squeeze, forward, right } = this;
    const { suspension: s, toFront, toRear, track, aero, massHeight } = spec;
    const stiff = TUNING.springs;
    let heave = 0;
    let roll = 0;
    let pitch = 0;
    const lean = Math.sin(p.roll);
    const nose = Math.sin(p.pitch);
    for (let i = 0; i < 4; i++) {
      BEFORE[i] = squeeze[i]!;
      const f = i < 2 ? toFront : -toRear;
      const r = (i % 2 === 0 ? -1 : 1) * track[i < 2 ? 0 : 1];
      squeeze[i] = HEIGHTS[i]! - (p.bob - r * lean + f * nose);
    }
    for (let i = 0; i < 4; i++) {
      const front = i < 2;
      const base = REST[front ? 0 : 1]!;
      const rate = 2 * Math.PI * (front ? s.frontHz : s.rearHz) * Math.sqrt(stiff);
      const spring = (base / G) * rate * rate;
      const damper = 2 * s.damping * TUNING.damping * (base / G) * rate;
      const bar = (front ? s.frontBar * TUNING.frontBar : s.rearBar * TUNING.rearBar) * stiff;
      const c = squeeze[i]!;
      const speed = clamp((c - BEFORE[i]!) / dt, -2.5, 2.5);
      const stop = Math.max(0, c - s.travel) * spring * 7;
      load[i] = Math.max(0, base + spring * c + damper * speed + bar * (c - squeeze[i ^ 1]!) + stop);
      const extra = load[i]! - base;
      heave += extra;
      roll -= (i % 2 === 0 ? -1 : 1) * track[front ? 0 : 1] * extra;
      pitch += (front ? toFront : -toRear) * extra;
    }
    const air = u * u;
    const frontDown = aero.frontLift * air;
    const rearDown = aero.rearLift * air;
    heave -= frontDown + rearDown + spec.mass * (gravity - G);
    pitch -= frontDown * toFront - rearDown * toRear;
    // Tyre forces act at the ground, the mass sits above: it leans out of the turn and dives under braking.
    roll -= right * massHeight;
    pitch += forward * massHeight;
    this.heaveRate += (heave / spec.mass) * dt;
    this.rollRate += (roll / spec.rollInertia) * dt;
    this.pitchRate += (pitch / spec.pitchInertia) * dt;
    p.bob = clamp(p.bob + this.heaveRate * dt, -0.2, 6);
    p.roll = clamp(p.roll + this.rollRate * dt, -0.3, 0.3);
    p.pitch = clamp(p.pitch + this.pitchRate * dt, -0.2, 0.2);
  }
}
