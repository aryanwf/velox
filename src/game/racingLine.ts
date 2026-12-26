import type { Track } from '../core/track';
import { cornerSpeeds } from './cornerSpeeds';

const EVERY = 8;
/** Metres kept from the edge of the road: half a car and a little air. */
const MARGIN = 1.7;
const ROUNDS = 2500;
/** Without a bend tighter than this there is little to gain, and long tracks take long. */
const WIDE = 300;

/** The quick way around a track: wide in, close to the apex, wide out. */
export interface RacingLine {
  /** Metres across the road, + is right. */
  offset(s: number): number;
  /** Metres to the right per metre driven. */
  drift(s: number): number;
  /** Curvature that the line adds to that of the road, 1/m, + bends right. */
  extra(s: number): number;
  /** Fastest speed for a sideways acceleration, all later bends included. */
  speed(s: number, grip: number): number;
}

/**
 * Finds the offsets that make the path as straight as the road allows, by moving every point towards the least bending
 * of its neighbours. Worked out once per track.
 */
export function racingLine(track: Track): RacingLine {
  const n = Math.max(8, Math.round(track.length / EVERY));
  const h = track.length / n;
  const road = Float64Array.from({ length: n }, (_, i) => track.curvature(i * h));
  const left = Float64Array.from({ length: n }, (_, i) => Math.min(0, track.edge(i * h, -1) + MARGIN));
  const right = Float64Array.from({ length: n }, (_, i) => Math.max(0, track.edge(i * h, 1) - MARGIN));
  const x = new Float64Array(n);
  const at = (i: number) => (track.closed ? (i + n) % n : Math.min(n - 1, Math.max(0, i)));
  /** Curvature of the path at a point: the road's, plus the bending of the offsets. */
  const bend = (i: number) => road[at(i)]! + (x[at(i + 1)]! - 2 * x[at(i)]! + x[at(i - 1)]!) / (h * h);
  const rounds = track.corners.some((c) => c.radius < WIDE) ? ROUNDS : ROUNDS / 12;
  for (let round = 0; round < rounds; round++) {
    // Over-relaxed steps against the gradient of the summed squared curvature.
    for (let i = 0; i < n; i++) {
      const gradient = (bend(i - 1) - 2 * bend(i) + bend(i + 1)) * h * h;
      x[i] = Math.min(right[i]!, Math.max(left[i]!, x[i]! - (1.6 / 6) * gradient));
    }
  }

  const path = Float64Array.from({ length: n }, (_, i) => bend(i));
  const read = (values: Float64Array, s: number) => {
    const place = track.wrap(s) / h;
    const i = Math.floor(place);
    const t = place - i;
    return values[at(i)]! * (1 - t) + values[at(i + 1)]! * t;
  };
  const speed = cornerSpeeds(track, (s) => read(path, s));
  return {
    offset: (s) => read(x, s),
    drift: (s) => (read(x, s + h / 2) - read(x, s - h / 2)) / h,
    extra: (s) => read(path, s) - track.curvature(s),
    speed,
  };
}
