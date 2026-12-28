import { gritShare } from '../core/motorway';
import { isWet, type RoadCondition } from '../core/roadCondition';
import { Track, trackPoint, type SurfaceSample } from '../core/track';
import type { Surface } from './car/car';
import type { GroundKind, Patch } from './car/ground';
import { TUNING } from './tuning';

/** Height of the lumps in deep snow. */
const RUTS = 0.03;
/** Height of the stones beyond the solid lines of the motorway. */
const STONES = 0.007;
/** Half the width over which a car feels how the ground beside the road leans. */
const LEAN = 0.8;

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

/** A track as the wheels feel it: its surface, a slightly uneven road, and puddles that match the picture. */
export class TrackSurface implements Surface {
  /** Set before a run starts, never during one. */
  condition: RoadCondition = { wetness: 0, standing: 0 };
  private readonly sample: SurfaceSample = { height: 0, normal: [0, 1, 0], curvature: 0, kind: 'asphalt', wet: 0, water: 0 };
  private readonly point = trackPoint();

  /** `puddleAt` returns 0..1 standing water. */
  constructor(
    readonly track: Track,
    private readonly puddleAt: (x: number, s: number) => number,
  ) {}

  under(x: number, s: number, speed: number, out: Patch): number {
    const { sample } = this;
    this.track.surface(s, x, sample);
    const paved = sample.kind === 'asphalt';
    const { standing } = this.condition;
    out.kind = paved && isWet(this.condition) ? 'wetAsphalt' : sample.kind;
    out.other = 'puddle';
    // Standing water lifts the tyres, the more the faster they go.
    out.share = paved && standing > 0 ? Math.min(1, standing * this.puddleAt(x, s)) * (0.2 + 0.8 * clamp((speed - 12) / 45, 0, 1)) : 0;
    // The drawn road is smooth, so the bumps stay below a centimetre.
    const bumps = 0.0045 * Math.sin(s * 0.31 + x * 0.35) + 0.0022 * Math.sin(s * 0.83 - x * 0.9 + 1.3) + 0.0012 * Math.sin(s * 2.7 + x * 1.7);
    // The car moves in the plane of the road, so slope and banking act as forces and only what sticks out of it counts here.
    const rough = sample.kind === 'deepSnow' ? RUTS * (Math.sin(s * 1.9 + x * 2.3) + 0.6 * Math.sin(s * 3.7 - x * 1.1)) : 0;
    let above = bumps * TUNING.roughness + rough;
    const { track } = this;
    if (track.map === 'highway' && (x > track.line(s, 1) || x < track.line(s, -1))) above += STONES * (Math.sin(s * 7.3 + x * 9) + 0.6 * Math.sin(s * 13.1 - x * 4));
    if (sample.kind === 'pavement') {
      const plane = this.track.sample(s, this.point);
      above += sample.height - plane.height + Math.tan(plane.bank) * x;
    }
    return above;
  }

  loose(x: number, s: number, halfWidth: number): number {
    return gritShare(this.track, s, x, halfWidth);
  }

  curvature(s: number): number {
    return this.track.curvature(s);
  }

  slope(s: number): number {
    return this.track.sample(s, this.point).grade;
  }

  bank(s: number, x: number): number {
    const road = Math.tan(this.track.sample(s, this.point).bank);
    const { relief } = this.track;
    if (!relief) return road;
    // The ploughed snow beside the road rises, and leads a car back before it meets anything solid.
    return road - (relief.height(s, x + LEAN) - relief.height(s, x - LEAN)) / (2 * LEAN);
  }

  dip(s: number): number {
    return (this.track.sample(s + 2, this.point).grade - this.track.sample(s - 2, this.point).grade) / 4;
  }

  barrier(s: number, side: -1 | 1): number {
    return this.track.edge(s, side) + side * this.track.runoff;
  }
}
