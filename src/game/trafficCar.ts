import type { Track } from '../core/track';
import type { TrafficCarState } from '../core/types';
import { TRAFFIC_SPECS } from '../core/vehicleSpecs';
import type { Body } from './contact';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Damage from which a car is a wreck. */
const WRECKED = 0.75;
const SIDE_GRIP = 8.5;

/**
 * A traffic car: the same planar rigid body as the hero, with simpler grip and a driver who holds it on course.
 * After a hit the driver loses control until the car runs straight again, or for good when it is a wreck.
 */
export class TrafficCar implements TrafficCarState, Body {
  s = 0;
  x = 0;
  yaw = 0;
  prevS = 0;
  prevX = 0;
  prevYaw = 0;
  speed = 0;
  steer = 0;
  throttle = 0;
  brake = 0;
  roll = 0;
  pitch = 0;
  bob = 0;
  type = 0;
  variant = 0;
  lane = 1;
  indicator: -1 | 0 | 1 = 0;
  hazard: 0 | 1 = 0;
  /** Seconds left of flashing the headlights. */
  flash = 0;
  /** Seconds the brake lights have been on. */
  braked = 0;
  damage = 0;
  wrecked = false;

  vx = 0;
  yawRate = 0;
  /** Seconds until the driver has the car back. */
  loose = 0;
  /** Seconds the car has stood still as a wreck. */
  stopped = 0;
  /** Where in the lane the driver aims, metres from its centre. */
  offset = 0;
  private rollRate = 0;
  private pitchRate = 0;

  constructor(readonly id: number) {}

  get spec() {
    return TRAFFIC_SPECS[this.type]!;
  }
  get mass(): number {
    return this.spec.mass;
  }
  get inertia(): number {
    const { length, width } = this.spec;
    return (this.mass * (length * length + width * width)) / 12;
  }
  get halfLength(): number {
    return this.spec.length / 2;
  }
  get halfWidth(): number {
    return this.spec.width / 2;
  }

  /** Puts the car on the road undamaged. */
  place(s: number, x: number, speed: number): void {
    this.s = s;
    this.x = x;
    this.speed = speed;
    this.yaw = this.steer = this.throttle = this.brake = this.roll = this.pitch = this.bob = 0;
    this.vx = this.yawRate = this.loose = this.stopped = this.damage = this.offset = 0;
    this.rollRate = this.pitchRate = this.indicator = this.hazard = 0;
    this.flash = this.braked = 0;
    this.wrecked = false;
    this.remember();
  }

  remember(): void {
    this.prevS = this.s;
    this.prevX = this.x;
    this.prevYaw = this.yaw;
  }

  knock(forward: number, right: number): void {
    this.pitchRate = clamp(this.pitchRate + (forward / this.mass) * 0.12, -1.6, 1.6);
    this.rollRate = clamp(this.rollRate - (right / this.mass) * 0.3, -2, 2);
  }

  /** The driver's reaction to a hit of this change in speed, m/s. */
  hurt(shock: number): void {
    if (shock < 1.5) return;
    this.damage = Math.min(1, this.damage + (shock / 22) ** 1.3);
    this.loose = Math.max(this.loose, clamp(shock * 0.14, 0.3, 2.5));
    if (this.damage >= WRECKED) this.wrecked = true;
  }

  /** `accel` in m/s² and `aim` (m, across the road) are what the driver wants. */
  step(dt: number, accel: number, aim: number, track?: Track): void {
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    let u = this.speed * cos - this.vx * sin;
    let w = this.speed * sin + this.vx * cos;
    this.loose = Math.max(0, this.loose - dt);
    // Control comes back only once the car points down the road again.
    const held = !this.wrecked && this.loose === 0 && Math.abs(this.yaw) < 0.7;
    // Someone spinning brakes hard; a wreck grinds along the road.
    const push = held ? accel : -Math.sign(u) * (this.wrecked ? 5.5 : 4);
    this.brake = this.wrecked ? 0 : held ? clamp(-accel / 6 - 0.1, 0, 1) : 1;
    this.throttle = held ? clamp(accel / 3, 0, 1) : 0;
    this.braked = this.brake > 0.08 ? this.braked + dt : 0;
    this.flash = Math.max(0, this.flash - dt);

    u = push < 0 && Math.abs(u) < -push * dt * 1.01 ? 0 : u + push * dt;
    const grip = SIDE_GRIP * (this.wrecked ? 0.75 : 1);
    // Stiff while rolling straight, saturated in a slide.
    const side = -clamp(w * 9, -grip, grip);
    w += side * dt;

    if (held) {
      const reach = clamp((aim - this.x) * 0.9, -2.6, 2.6);
      const course = -Math.atan2(reach, Math.max(7, this.speed));
      this.steer = clamp(reach / 2.6, -1, 1);
      this.yawRate += ((course - this.yaw) * 14 - this.yawRate * 6.5) * dt;
    } else {
      // A slide turns the nose towards the direction of travel, like the hero's rear pods do.
      this.yawRate += (clamp(-w * 0.12, -0.8, 0.8) * (Math.abs(u) > 3 ? 1 : 0) - this.yawRate * (this.wrecked ? 1.1 : 1.6)) * dt;
      if (this.wrecked && Math.abs(u) + Math.abs(w) < 0.5) this.yawRate *= 1 - Math.min(1, dt * 6);
    }
    this.speed = u * cos + w * sin;
    this.vx = w * cos - u * sin;

    const along = this.speed * (track?.progress(this.s, this.x) ?? 1);
    // Drivers steer along the road; a car out of control goes straight on.
    if (!held && track) {
      const turning = track.curvature(this.s) * along;
      const { speed } = this;
      this.speed += turning * this.vx * dt;
      this.vx -= turning * speed * dt;
      this.yaw += turning * dt;
    }
    this.s += along * dt;
    this.x += this.vx * dt;
    this.yaw += this.yawRate * dt;
    this.stopped = Math.abs(this.speed) < 0.5 ? this.stopped + dt : 0;
    if (!held && this.stopped > 1 && Math.abs(this.yaw) > 0.7) this.wrecked = true;

    // Body motion on its pods: into the turn when driven, sagging on dead pods as a wreck.
    const lean = this.wrecked ? 0.07 * (this.variant > 0.5 ? 1 : -1) : clamp(side * 0.006, -0.05, 0.05);
    const nod = this.wrecked ? -0.02 : clamp(push * 0.004, -0.035, 0.02);
    this.rollRate += ((lean - this.roll) * 110 - this.rollRate * 7) * dt;
    this.pitchRate += ((nod - this.pitch) * 110 - this.pitchRate * 7) * dt;
    this.roll = clamp(this.roll + this.rollRate * dt, -0.3, 0.3);
    this.pitch = clamp(this.pitch + this.pitchRate * dt, -0.15, 0.15);
    const rest = this.wrecked ? 0.12 - this.spec.hoverHeight : 0;
    this.bob += (rest - this.bob) * Math.min(1, dt * 2);
  }
}
