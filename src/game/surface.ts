import { Track, type SurfaceSample } from '../core/track';
import type { Surface } from './car/car';
import type { GroundKind, Patch } from './car/ground';
import { TUNING } from './tuning';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** An endless flat test pad. */
export const pad = (kind: GroundKind = 'asphalt'): Surface => ({
  under: (_x, _s, _speed, out) => {
    out.kind = out.other = kind;
    out.share = 0;
    return 0;
  },
  curvature: () => 0,
});
export const FLAT: Surface = pad();

/** The city street until the routes are driven: straight for ever, on the shared track model. */
export const straightStreet = (): Track => new Track({ id: 'street', name: 'Street', map: 'city', closed: false, segments: [{ length: 1024 }] });

/** A track as the wheels feel it: its surface, a slightly uneven road, and puddles that match the picture. */
export class TrackSurface implements Surface {
  /** 0 dry .. 1 soaked. */
  wet = 0;
  private readonly sample: SurfaceSample = { height: 0, normal: [0, 1, 0], curvature: 0, kind: 'asphalt', wet: 0, water: 0 };

  /** `puddleAt` returns 0..1 standing water. */
  constructor(
    private readonly track: Track,
    private readonly puddleAt: (x: number, s: number) => number,
  ) {}

  under(x: number, s: number, speed: number, out: Patch): number {
    const { sample } = this;
    this.track.surface(s, x, sample);
    out.kind = sample.kind === 'asphalt' && this.wet > 0.5 ? 'wetAsphalt' : sample.kind;
    out.other = 'puddle';
    // Standing water lifts the tyres, the more the faster they go.
    out.share = sample.kind === 'asphalt' ? this.wet * this.puddleAt(x, s) * (0.2 + 0.8 * clamp((speed - 12) / 45, 0, 1)) : 0;
    // The drawn road is smooth, so the bumps stay below a centimetre.
    const bumps = 0.0045 * Math.sin(s * 0.31 + x * 0.35) + 0.0022 * Math.sin(s * 0.83 - x * 0.9 + 1.3) + 0.0012 * Math.sin(s * 2.7 + x * 1.7);
    return sample.height + bumps * TUNING.roughness;
  }

  curvature(s: number): number {
    return this.track.curvature(s);
  }
}
