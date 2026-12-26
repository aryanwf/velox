import { ROAD } from '../core/config';
import type { PlayerState, PodState } from '../core/types';
import { HERO_SPEC } from '../core/vehicleSpecs';
import type { Controls } from './controls';
import { TUNING } from './tuning';

const G = 9.81;
/** Bollards and lamp posts stand just behind the kerb. */
export const BARRIER = ROAD.halfWidth + 0.45;
const HALF_LENGTH = HERO_SPEC.length / 2;
const HALF_WIDTH = HERO_SPEC.width / 2;
const TRACK = HERO_SPEC.pods[1]![0];
const AXLE = HERO_SPEC.pods[3]![2];
const ROLL_INERTIA = 480;
const PITCH_INERTIA = 1900;
const MAX_POD_STEER = 0.6;
const REVERSE_SPEED = 7;
const WALL_BOUNCE = 0.22;
const WALL_FRICTION = 0.28;

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const smooth = (t: number) => t * t * (3 - 2 * t);

/** Height of the surface the pods feel. The drawn road is flat, so this stays within a few centimetres. */
export function groundHeight(x: number, s: number, scale = 1): number {
  const waves =
    0.016 * Math.sin(s * 0.27 + x * 0.35) +
    0.009 * Math.sin(s * 0.71 - x * 0.9 + 1.3) +
    0.004 * Math.sin(s * 2.3 + x * 1.7);
  const kerb = ROAD.kerbHeight * smooth(clamp((Math.abs(x) - ROAD.halfWidth) / 0.25, 0, 1));
  return waves * TUNING.roughness * scale + kerb;
}

/** Sideways force, as a share of the maximum, for a slip angle: rises to 1 at peakSlip, then falls to slideGrip. */
function slipCurve(angle: number): number {
  const a = Math.abs(angle) / TUNING.peakSlip;
  const force = a < 1 ? a * (1.5 - 0.5 * a * a) : TUNING.slideGrip + (1 - TUNING.slideGrip) / (1 + 0.6 * (a - 1) ** 2);
  return Math.sign(angle) * force;
}

export interface Surroundings {
  /** 0..1 standing water. */
  puddleAt(x: number, s: number): number;
  /** 0 dry .. 1 soaked. */
  wet: number;
}

/**
 * The hero as a rigid body: position, heading and their rates in the plane, and heave, roll and pitch on four sprung pods.
 * Sideways force comes from the pods' field and saturates with slip, so heading and direction of travel can differ.
 */
export class HeroDynamics {
  /** Velocity across the road, m/s, + is right. The velocity along it is player.speed. */
  vx = 0;
  /** + turns the nose left. */
  yawRate = 0;
  heaveRate = 0;
  rollRate = 0;
  pitchRate = 0;
  /** Acceleration along the nose in the last step, m/s². */
  accel = 0;
  /** SpeedFeel.speed: steering gets heavier, grip thinner and the road rougher with it. */
  strain = 0;
  /** Lane the assist settles into after a tap; null while steering. */
  private laneGoal: number | null = null;
  private readonly ground = HERO_SPEC.pods.map(() => 0);

  constructor(readonly state: PlayerState) {}

  reset(): void {
    this.vx = this.yawRate = this.heaveRate = this.rollRate = this.pitchRate = this.accel = this.strain = 0;
    this.laneGoal = null;
    const p = this.state;
    HERO_SPEC.pods.forEach(([px, , pz], i) => {
      this.ground[i] = groundHeight(p.x + px, p.s - pz);
      Object.assign(p.pods[i] as PodState, { compression: 0, load: 1 });
    });
  }

  step(dt: number, input: Controls, assist: number, around: Surroundings): void {
    const T = TUNING;
    const p = this.state;
    const sin = Math.sin(p.yaw);
    const cos = Math.cos(p.yaw);
    /** Velocity along the nose and to the right of it. */
    const u = p.speed * cos - this.vx * sin;
    const w = p.speed * sin + this.vx * cos;

    this.readControls(dt, input);

    const water = (ahead: number) =>
      around.wet === 0 ? 0 : around.wet * around.puddleAt(p.x - sin * ahead, p.s + cos * ahead);
    const planing = T.puddleLoss * clamp(Math.abs(u) / 40, 0, 1);
    const waterFront = water(AXLE);
    const waterRear = water(-AXLE);
    const [fl, fr, rl, rr] = p.pods as [PodState, PodState, PodState, PodState];
    const lift = (T.mass * G + T.downforce * u * u) / 2;
    const loadFront = ((lift * (fl.load + fr.load)) / 2) * (1 - planing * waterFront);
    const loadRear = ((lift * (rl.load + rr.load)) / 2) * (1 - planing * waterRear);

    // Brakes push against the direction of travel, and share the grip with steering.
    const reversing = p.brake > 0 && u < 1;
    const braking = reversing ? 0 : p.brake * 0.86;
    const rearBraking = Math.max(braking, p.handbrake ? 0.45 : 0);
    const sideShare = (used: number) => Math.sqrt(1 - used * used);

    const pace = Math.max(4, Math.abs(u));
    const front = w - AXLE * this.yawRate;
    const rear = w + AXLE * this.yawRate;
    const frontAngle = Math.atan2(front, pace);
    // The pods steer to a slip angle, so they turn into a slide by themselves until they reach their stop.
    const wanted = this.steering(p, assist) * T.peakSlip;
    p.podSteer = clamp(frontAngle + wanted, -MAX_POD_STEER, MAX_POD_STEER);
    const grip = T.grip * (1 - T.speedGripLoss * this.strain);
    const frontMax = grip * loadFront * sideShare(braking);
    const rearMax = grip * T.rearGrip * loadRear * sideShare(rearBraking) * (p.handbrake ? T.handbrakeGrip : 1);
    // At walking pace the force may stop the sliding, not reverse it.
    const settle = (0.25 * T.mass) / dt;
    const limit = (force: number, slide: number) => (pace > 8 ? force : clamp(force, -Math.abs(slide) * settle, Math.abs(slide) * settle));
    const frontForce = limit(-frontMax * slipCurve(frontAngle - p.podSteer), front - Math.tan(p.podSteer) * u);
    const rearForce = limit(-rearMax * slipCurve(Math.atan2(rear, pace)), rear);

    const top = Math.min(T.thrust, T.power / Math.max(1, Math.abs(u)));
    const jets = p.thrust * top + p.boost * T.boostForce;
    const brakes = T.brakeGrip * (braking * loadFront + rearBraking * loadRear) * clamp(u, -1, 1);
    const coast = T.mass * T.coastDrag * (1 - p.thrust * 0.75) * clamp(u / 3, -1, 1);
    const wading = (waterFront + waterRear) * 180 * clamp(u / 30, -1, 1);
    const reverse = reversing && u > -REVERSE_SPEED ? -4000 * p.brake : 0;
    const along = jets + reverse - brakes - coast - wading - T.drag * u * Math.abs(u);
    const across = frontForce + rearForce - T.drag * 2 * w * Math.abs(w);

    const ax = (along - frontForce * Math.sin(p.podSteer) * 0.5) / T.mass;
    const ay = across / T.mass;
    this.accel = ax;
    p.speed += (ax * cos + ay * sin) * dt;
    this.vx += (ay * cos - ax * sin) * dt;
    this.yawRate += ((AXLE * (rearForce - frontForce)) / T.yawInertia - this.yawRate * 0.9) * dt;

    p.s += p.speed * dt;
    p.x += this.vx * dt;
    p.yaw += this.yawRate * dt;
    p.slip = Math.abs(u) + Math.abs(w) < 2 ? 0 : Math.atan2(w, Math.abs(u));
    this.suspend(dt, ax, ay);
  }

  /** Applies an impulse in N s at a point given relative to the centre of mass. */
  push(alongS: number, alongX: number, atS: number, atX: number): void {
    const { mass, yawInertia } = TUNING;
    this.state.speed += alongS / mass;
    this.vx += alongX / mass;
    // + yaw is left, so a push to the left ahead of the centre is positive.
    this.yawRate += (atX * alongS - atS * alongX) / yawInertia;
    const { yaw } = this.state;
    const forward = alongS * Math.cos(yaw) - alongX * Math.sin(yaw);
    const right = alongS * Math.sin(yaw) + alongX * Math.cos(yaw);
    this.pitchRate = clamp(this.pitchRate + (forward * 0.12) / PITCH_INERTIA, -2, 2);
    this.rollRate = clamp(this.rollRate - (right * 0.12) / ROLL_INERTIA, -2.5, 2.5);
  }

  /** Inverse mass felt by a push along (nS, nX) at a point. */
  inverseMass(nS: number, nX: number, atS: number, atX: number): number {
    const lever = atX * nS - atS * nX;
    return 1 / TUNING.mass + (lever * lever) / TUNING.yawInertia;
  }

  /** Corners against the barriers, with bounce and scraping friction. Returns the hardest closing speed, 0 without a hit. */
  hitBarriers(): number {
    const p = this.state;
    const sin = Math.sin(p.yaw);
    const cos = Math.cos(p.yaw);
    let hardest = 0;
    let depth = 0;
    for (const f of [HALF_LENGTH, -HALF_LENGTH]) {
      for (const r of [HALF_WIDTH, -HALF_WIDTH]) {
        const atX = r * cos - f * sin;
        const atS = r * sin + f * cos;
        const side = Math.sign(p.x);
        const over = side * (p.x + atX) - BARRIER;
        if (over <= 0) continue;
        if (over > Math.abs(depth)) depth = side * over;
        const closing = side * (this.vx - this.yawRate * atS);
        if (closing <= 0) continue;
        hardest = Math.max(hardest, closing);
        const bounce = closing > 1 ? WALL_BOUNCE : 0;
        const normal = ((1 + bounce) * closing) / this.inverseMass(0, side, atS, atX);
        const sliding = p.speed + this.yawRate * atX;
        const grip = Math.min(WALL_FRICTION * normal, Math.abs(sliding) / this.inverseMass(1, 0, atS, atX));
        this.push(-Math.sign(sliding) * grip, -side * normal, atS, atX);
      }
    }
    p.x -= depth;
    return hardest;
  }

  private readControls(dt: number, input: Controls): void {
    const T = TUNING;
    const p = this.state;
    const rate = T.steerSpeed * (1 - T.speedSteerLoss * this.strain) * dt;
    p.steer += clamp(input.steer - p.steer, -rate, rate);
    p.brake = input.brake;
    p.handbrake = input.handbrake;
    // An empty boost needs a little charge before it fires again, so it cannot stutter.
    const firing = input.boost && p.boostCharge > (p.boost > 0.5 ? 0 : 0.1);
    // Boosting opens the main jets as well.
    p.throttle = firing ? 1 : input.throttle;
    p.thrust += (p.throttle - p.thrust) * (1 - Math.exp(-dt / T.spool));
    p.boost += ((firing ? 1 : 0) - p.boost) * (1 - Math.exp(-dt / 0.12));
    p.boostCharge = clamp(p.boostCharge + (firing ? -dt / T.boostSeconds : dt / T.boostRecharge), 0, 1);
  }

  /** How hard the front pods should turn the car, -1..1. */
  private steering(p: PlayerState, assist: number): number {
    if (p.handbrake) return p.steer * 0.7;
    const T = TUNING;
    const fast = Math.max(6, Math.abs(p.speed));
    // Steering sets a direction of travel. The assist brings the car there, and back along the road on release.
    const reach = Math.min(T.laneSpeed, fast * 0.6);
    const settling = this.settle(reach);
    const target = p.steer * reach + (settling - p.steer * reach) * (1 - Math.min(1, Math.abs(p.steer) * 4)) * T.laneAssist;
    const cornering = T.cornering * (1 - T.speedSteerLoss * this.strain);
    const bend = clamp((target - this.vx) * T.steerResponse, -cornering, cornering);
    // Below about 20 km/h the heading matters more than the direction of travel.
    const course = Math.atan2(target, fast);
    const slow = clamp(1 - Math.abs(p.speed) / 8, 0, 1);
    const turn = (bend / cornering) * (1 - slow) + clamp((course + p.yaw) * 2.5, -1, 1) * slow;
    // Turn rate that fits the bend; any more is a spin and gets countered.
    const spin = this.yawRate + bend / fast;
    const helped = clamp(turn + spin * 1.1 + (p.yaw + course) * 1.6, -1, 1);
    return p.steer + (helped - p.steer) * assist;
  }

  /** Sideways speed that brings the car into a lane once the steering is let go, so that a tap is one lane. */
  private settle(reach: number): number {
    const p = this.state;
    if (Math.abs(p.steer) > 0.25) {
      this.laneGoal = null;
      return 0;
    }
    if (this.laneGoal === null || Math.abs(this.laneGoal - p.x) > ROAD.laneWidth * 1.1) {
      const heading = Math.abs(this.vx) > 0.8 ? Math.sign(this.vx) : 0;
      // The first lane ahead of the drift that the car can still stop in; otherwise the nearest.
      const stop = p.x + (heading * this.vx * this.vx) / (2.6 * TUNING.cornering);
      const ahead = ROAD.lanes.filter((x) => heading !== 0 && (x - stop) * heading > -0.6 && (x - p.x) * heading > 0.3);
      const choices = ahead.length > 0 ? ahead : ROAD.lanes;
      this.laneGoal = choices.reduce((near, x) => (Math.abs(x - stop) < Math.abs(near - stop) ? x : near));
    }
    const off = this.laneGoal - p.x;
    return Math.sign(off) * Math.min(reach, Math.abs(off) * 2.6, Math.sqrt(2 * 7 * Math.abs(off)));
  }

  private suspend(dt: number, ax: number, ay: number): void {
    const T = TUNING;
    const p = this.state;
    const omega = 2 * Math.PI * T.heaveHz;
    const spring = (T.mass * omega * omega) / 4;
    const damper = (2 * T.heaveDamping * T.mass * omega) / 4;
    const rest = (T.mass * G) / 4;
    let heave = 0;
    let roll = 0;
    let pitch = 0;
    const sin = Math.sin(p.yaw);
    const cos = Math.cos(p.yaw);
    HERO_SPEC.pods.forEach(([right, , back], i) => {
      const ahead = -back;
      const ground = groundHeight(p.x + right * cos - ahead * sin, p.s + right * sin + ahead * cos, 1 + T.speedBusy * this.strain);
      const groundRate = clamp((ground - (this.ground[i] as number)) / dt, -1.5, 1.5);
      this.ground[i] = ground;
      const squeeze = ground - (p.bob - right * Math.sin(p.roll) + ahead * Math.sin(p.pitch));
      const squeezeRate = groundRate - (this.heaveRate - right * this.rollRate + ahead * this.pitchRate);
      // The field stiffens sharply when the gap is nearly closed, and holds the car down when it is stretched.
      const stop = Math.max(0, squeeze - 0.14) * spring * 5;
      const lift = clamp(rest + spring * squeeze + damper * squeezeRate + stop, -rest * 1.5, rest * 5);
      const pod = p.pods[i] as PodState;
      pod.compression = squeeze;
      pod.load = Math.max(0, lift / rest);
      heave += lift - rest;
      roll -= right * (lift - rest);
      pitch += ahead * (lift - rest);
    });
    // The pods lean the car into a turn, like a boat; its mass then swings past the target and back.
    roll += (ay / T.cornering) * T.bank * 4 * spring * TRACK * TRACK;
    pitch += T.mass * clamp(ax, -20, 20) * (T.pitchLever - 0.2);
    this.heaveRate += (heave / T.mass) * dt;
    this.rollRate += (roll / ROLL_INERTIA) * dt;
    this.pitchRate += (pitch / PITCH_INERTIA) * dt;
    p.bob = clamp(p.bob + this.heaveRate * dt, -0.2, 0.6);
    p.roll = clamp(p.roll + this.rollRate * dt, -0.35, 0.35);
    p.pitch = clamp(p.pitch + this.pitchRate * dt, -0.2, 0.2);
  }
}
