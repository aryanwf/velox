import type { CarSpec } from './spec';

const RPM = 60 / (2 * Math.PI);

/** Wheel order everywhere: front left, front right, rear left, rear right. */
export type Wheels = [number, number, number, number];

/** Engine, clutch, gearbox and differentials. Couplings are solved as constraints, so they never oscillate. */
export class Drivetrain {
  /** Engine speed, rad/s. */
  engine = 0;
  /** -1 reverse, 0 neutral, 1 and up forward. */
  gear = 1;
  /** Seconds left of a gear change. */
  shifting = 0;
  /** Torque through the clutch in the last step, N m. */
  through = 0;
  private wait = 0;

  constructor(public spec: CarSpec) {
    this.reset(0);
  }

  /** Another gearbox, perhaps under a car that is moving. It may not have the gear that was in. */
  fit(spec: CarSpec): void {
    this.spec = spec;
    this.gear = Math.min(this.gear, spec.gears.ratios.length);
  }

  reset(speed: number): void {
    const { spec } = this;
    this.gear = 1;
    this.shifting = this.wait = this.through = 0;
    while (this.gear < spec.gears.ratios.length && this.rpmIn(this.gear, speed) > spec.engine.redline * 0.8) this.gear++;
    this.engine = Math.max(spec.engine.idle, this.rpmIn(this.gear, speed)) / RPM;
  }

  get rpm(): number {
    return this.engine * RPM;
  }

  get ratio(): number {
    const { ratios, reverse, final } = this.spec.gears;
    if (this.shifting > 0 || this.gear === 0) return 0;
    return (this.gear < 0 ? -reverse : ratios[this.gear - 1]!) * final;
  }

  /** Engine speed in a gear at a road speed, without wheelspin. */
  rpmIn(gear: number, speed: number): number {
    return ((Math.abs(speed) / this.spec.radius[this.spec.drive.front > 0.5 ? 0 : 1]) * this.spec.gears.ratios[gear - 1]! * this.spec.gears.final) * RPM;
  }

  /** Full-throttle torque at an engine speed. */
  torque(rpm: number): number {
    const points = this.spec.engine.torque;
    if (rpm <= points[0]![0]) return points[0]![1];
    for (let i = 1; i < points.length; i++) {
      const [to, high] = points[i]!;
      const [from, low] = points[i - 1]!;
      if (rpm <= to) return low + ((high - low) * (rpm - from)) / (to - from);
    }
    return 0;
  }

  change(gear: number): void {
    if (gear === this.gear || this.shifting > 0 || gear < -1 || gear > this.spec.gears.ratios.length) return;
    this.gear = gear;
    this.shifting = this.spec.gears.shift;
    this.wait = 0.45;
  }

  /** Picks gears like a good driver: high revs on full throttle, lower ones when cruising, and early downshifts under braking. */
  automatic(dt: number, speed: number, throttle: number, brake: number, sliding: boolean): void {
    this.wait = Math.max(0, this.wait - dt);
    if (this.gear < 1 || this.shifting > 0 || this.wait > 0) return;
    const { redline } = this.spec.engine;
    const now = this.rpmIn(this.gear, speed);
    const up = redline * (0.55 + 0.41 * throttle);
    if (!sliding && now > up && this.gear < this.spec.gears.ratios.length && brake < 0.1) this.change(this.gear + 1);
    else if (this.gear > 1) {
      const lower = this.rpmIn(this.gear - 1, speed);
      const below = redline * (brake > 0.2 ? 0.82 : 0.28 + 0.5 * throttle);
      if (lower < below) this.change(this.gear - 1);
    }
  }

  /** Changes the wheel speeds `omega` by engine, clutch and differentials. The road has already acted on them. */
  step(dt: number, omega: Wheels, throttle: number): void {
    const { engine: e, drive, wheelInertia } = this.spec;
    this.shifting = Math.max(0, this.shifting - dt);
    const { rpm, ratio } = this;
    const revs = rpm < e.idle ? Math.max(throttle, Math.min(1, (e.idle - rpm) / 250)) : throttle;
    const fuel = rpm > e.redline || this.shifting > 0 ? 0 : revs;
    const own = fuel * this.torque(rpm) - (1 - fuel) * e.braking * (0.3 + (0.7 * rpm) / e.redline);
    this.engine = Math.max(0, this.engine + (dt * own) / e.inertia);
    this.through = 0;

    const { front } = drive;
    if (ratio !== 0) {
      const driven = (front * (omega[0] + omega[1]) + (1 - front) * (omega[2] + omega[3])) / 2;
      const ease = (front ** 2 + (1 - front) ** 2) / (2 * wheelInertia);
      const slip = this.engine - driven * ratio;
      // Below walking pace the clutch slips, and lets go entirely at idle.
      const coupled = Math.abs(driven * ratio) * RPM > e.idle * 1.2;
      const grab = coupled ? 1 : Math.min(1, Math.max(0, (this.rpm - e.idle * 0.98) / 1700));
      const most = e.clutch * grab;
      const torque = Math.min(most, Math.max(-most, slip / (dt * (1 / e.inertia + ratio * ratio * ease))));
      this.engine -= (dt * torque) / e.inertia;
      this.through = torque;
      const turn = (dt * torque * ratio) / (2 * wheelInertia);
      omega[0] += turn * front;
      omega[1] += turn * front;
      omega[2] += turn * (1 - front);
      omega[3] += turn * (1 - front);
    }

    const flow = Math.abs(this.through * ratio);
    const lock = this.through * ratio >= 0 ? drive.lock : drive.coastLock;
    if (front > 0) this.tie(dt, omega, 0, 1, drive.preload + lock * flow * front);
    if (front < 1) this.tie(dt, omega, 2, 3, drive.preload + lock * flow * (1 - front));
    if (front > 0 && front < 1) {
      // Centre differential between the axles.
      const difference = (omega[0] + omega[1] - omega[2] - omega[3]) / 2;
      const most = drive.preload + 0.35 * flow;
      const torque = Math.min(most, Math.max(-most, (difference * wheelInertia) / dt));
      const turn = (dt * torque) / (2 * wheelInertia);
      omega[0] -= turn;
      omega[1] -= turn;
      omega[2] += turn;
      omega[3] += turn;
    }
  }

  /** Limited slip: pulls two wheels towards the same speed with at most this torque. */
  private tie(dt: number, omega: Wheels, a: 0 | 2, b: 1 | 3, most: number): void {
    const { wheelInertia } = this.spec;
    const torque = Math.min(most, Math.max(-most, ((omega[a] - omega[b]) * wheelInertia) / (2 * dt)));
    omega[a] -= (dt * torque) / wheelInertia;
    omega[b] += (dt * torque) / wheelInertia;
  }
}
