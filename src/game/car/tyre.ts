import type { CompoundId, Ground } from './ground';
import type { TyreSpec } from './spec';

/** Slip is capped here, in multiples of the peak, so that a spinning wheel recovers quickly. */
const MOST_SLIP = 9;

/** 0..1 how far a temperature is outside what a compound likes. */
const off = (degrees: number) => Math.min(1, Math.max(0, degrees / 50));

const stiffness = (shape: number) => Math.tan(Math.PI / (2 * shape));

/** Share of the friction used at a combined slip of `rho` peaks: rises to 1 at 1, then falls. */
export const gripCurve = (rho: number, shape: number): number => Math.sin(shape * Math.atan(stiffness(shape) * rho));

/** Slip that gives a wanted share of the friction, on the rising side of the curve. */
export const slipFor = (share: number, shape: number): number => Math.tan(Math.asin(Math.min(1, Math.max(-1, share))) / shape) / stiffness(shape);

/** Degrees Celsius between which each compound grips best. Those for snow and ice are fine when cold. */
export const WORKING_HEAT: Readonly<Record<CompoundId, readonly [from: number, to: number]>> = {
  street: [50, 115], rain: [35, 90], slick: [65, 120], winter: [0, 75], studded: [-20, 70],
};
/** After a warm-up lap and the wait on the grid. */
const AT_START = 45;
/** J for one degree. */
const CAPACITY = 4700;
const AIR = 14;
/** Slip energy that wears a tyre out, J. */
const LIFE = 9e7;

/** One tyre. The slip builds up over a short distance, which also keeps the car still when it stands on a slope. */
export class Tyre {
  /** Forward and sideways slip: ratio, and tangent of the slip angle. + is spinning, and sliding to the right. */
  ratio = 0;
  tangent = 0;
  /** Forces on the car in the wheel's own directions, N: forwards and to the right. */
  forward = 0;
  right = 0;
  /** Combined slip in multiples of the peak: below 1 it grips, above it slides. */
  rho = 0;
  /** Most force it can give right now, N. */
  limit = 0;
  /** Degrees Celsius. */
  temperature = AT_START;
  /** 0 new .. 1 worn out. */
  wear = 0;

  /** Share of the friction that heat and wear leave. */
  condition([cold, hot]: readonly [from: number, to: number]): number {
    return (1 - 0.06 * off(cold - this.temperature) - 0.09 * off(this.temperature - hot)) * (1 - 0.1 * this.wear);
  }

  /** Sliding heats and wears the tread; air and water cool it. `slipping` is the speed of the tread over the road. */
  age(dt: number, slipping: number, speed: number, load: number, wet: boolean): void {
    const work = Math.hypot(this.forward, this.right) * slipping;
    const flex = 0.023 * load * speed;
    const cooling = (0.006 + 0.0002 * speed) * (wet ? 1.25 : 1);
    this.temperature += dt * ((0.5 * work + flex) / CAPACITY - (this.temperature - AIR) * cooling);
    this.wear = Math.min(1, this.wear + (work * dt) / LIFE);
  }

  renew(): void {
    this.temperature = AT_START;
    this.wear = 0;
  }

  reset(): void {
    this.ratio = this.tangent = this.forward = this.right = this.rho = 0;
  }

  /**
   * `along` and `across` are the speeds of the contact point, `tread` that of the tread, m/s.
   * `load` is the weight on the wheel, `rest` its static share, and `friction` includes the ground, whose curve is in `ground`.
   */
  update(dt: number, spec: TyreSpec, along: number, across: number, tread: number, load: number, rest: number, friction: number, ground: Ground): void {
    const rolled = Math.abs(along);
    const build = dt / spec.relaxation;
    this.ratio = (this.ratio + build * (tread - along)) / (1 + build * rolled);
    this.tangent = (this.tangent + build * across) / (1 + build * rolled);
    let x = this.ratio / (spec.peakRatio * ground.peak);
    let y = this.tangent / (spec.peakAngle * ground.peak);
    this.rho = Math.hypot(x, y);
    if (this.rho > MOST_SLIP) {
      const cut = MOST_SLIP / this.rho;
      this.ratio *= cut;
      this.tangent *= cut;
      x *= cut;
      y *= cut;
      this.rho = MOST_SLIP;
    }
    if (load <= 0) {
      this.forward = this.right = this.limit = 0;
      return;
    }
    // A tyre under more load grips a little less for each newton.
    const most = friction * load * Math.max(0.3, 1 - spec.loadLoss * (load / rest - 1));
    this.limit = most;
    const share = gripCurve(Math.max(1e-6, this.rho), ground.shape) / Math.max(1e-6, this.rho);
    this.forward = most * share * x;
    this.right = -most * share * y;
    // Near standstill the slip acts like a spring; this is its damper.
    if (rolled < 2) {
      const damp = 0.35 * load * (1 - rolled / 2);
      this.forward += damp * (tread - along);
      this.right -= damp * across;
      // Friction is still the limit.
      const over = Math.hypot(this.forward, this.right) / most;
      if (over > 1) {
        this.forward /= over;
        this.right /= over;
      }
    }
  }
}
