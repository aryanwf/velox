import { ROAD } from '../core/config';
import type { Surface } from './car/car';
import type { GroundKind, Patch } from './car/ground';
import { TUNING } from './tuning';

const smooth = (t: number) => t * t * (3 - 2 * t);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** An endless flat test pad. */
export const pad = (kind: GroundKind = 'asphalt'): Surface => ({
  height: () => 0,
  ground: (_x, _s, _speed, out) => void Object.assign(out, { kind, other: kind, share: 0 }),
  curvature: () => 0,
});
export const FLAT: Surface = pad();

/** The city street: a slightly uneven road with raised kerbs, and puddles that match the picture. */
export class Street implements Surface {
  /** 0 dry .. 1 soaked. */
  wet = 0;

  /** `puddleAt` returns 0..1 standing water. */
  constructor(private readonly puddleAt: (x: number, s: number) => number) {}

  /** The drawn road is flat, so the bumps stay below a centimetre. */
  height(x: number, s: number): number {
    const bumps = 0.0045 * Math.sin(s * 0.31 + x * 0.35) + 0.0022 * Math.sin(s * 0.83 - x * 0.9 + 1.3) + 0.0012 * Math.sin(s * 2.7 + x * 1.7);
    const kerb = ROAD.kerbHeight * smooth(clamp((Math.abs(x) - ROAD.halfWidth) / 0.3, 0, 1));
    return bumps * TUNING.roughness + kerb;
  }

  ground(x: number, s: number, speed: number, out: Patch): void {
    if (Math.abs(x) > ROAD.halfWidth) {
      out.kind = 'pavement';
      out.share = 0;
      return;
    }
    out.kind = this.wet > 0.5 ? 'wet' : 'asphalt';
    out.other = 'puddle';
    // Standing water lifts the tyres, the more the faster they go.
    out.share = this.wet * this.puddleAt(x, s) * (0.2 + 0.8 * clamp((speed - 12) / 45, 0, 1));
  }

  curvature(): number {
    return 0;
  }
}
