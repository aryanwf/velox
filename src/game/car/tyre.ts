import type { Ground } from './ground';
import type { TyreSpec } from './spec';

/** Slip is capped here, in multiples of the peak, so that a spinning wheel recovers quickly. */
const MOST_SLIP = 9;

const stiffness = (shape: number) => Math.tan(Math.PI / (2 * shape));

/** Share of the friction used at a combined slip of `rho` peaks: rises to 1 at 1, then falls. */
export const gripCurve = (rho: number, shape: number): number => Math.sin(shape * Math.atan(stiffness(shape) * rho));

/** Slip that gives a wanted share of the friction, on the rising side of the curve. */
export const slipFor = (share: number, shape: number): number => Math.tan(Math.asin(Math.min(1, Math.max(-1, share))) / shape) / stiffness(shape);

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
      this.forward = this.right = 0;
      return;
    }
    // A tyre under more load grips a little less for each newton.
    const most = friction * load * (1 - spec.loadLoss * (load / rest - 1));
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
