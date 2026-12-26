import { LINE_STEP, racingLine } from '../core/racingLine';
import type { Corner, Track } from '../core/track';

/** Bends wider than this are taken flat out: no kerbs, no markers and no line worth rubbering in. */
export const RACING_RADIUS = 160;
export const racingCorners = (track: Track): readonly Corner[] => track.corners.filter((c) => c.radius <= RACING_RADIUS);

/** Metres before a corner at which a car on the racing line starts to brake for it. */
export function brakingDistance(track: Track, corner: Corner): number {
  const line = racingLine(track);
  let distance = 0;
  while (distance < 200 && line.speed(corner.from - distance - LINE_STEP) > line.speed(corner.from - distance)) distance += LINE_STEP;
  return Math.min(150, Math.max(25, distance));
}

export interface Rubber {
  /** Offset of the racing line, one value per LINE_STEP. */
  readonly offset: Float32Array;
  /** 0..1, how much rubber lies there: most where the tyres work hardest. */
  readonly rubber: Float32Array;
  /** 0..1, skid marks: highest where cars brake. */
  readonly skids: Float32Array;
}

/** What the cars on the racing line leave on the road. */
export function layRubber(track: Track): Rubber {
  if (racingCorners(track).length === 0) return { offset: new Float32Array(1), rubber: new Float32Array(1).fill(0.15), skids: new Float32Array(1) };
  const line = racingLine(track);
  const { car, offsets: offset } = line;
  const skids = offset.map((_, i) => {
    const s = i * LINE_STEP;
    const v = line.speed(s);
    const next = line.speed(s + LINE_STEP);
    return Math.min(1, Math.max(0, (v * v - next * next) / (2 * LINE_STEP * car.brakes)));
  });
  const rubber = offset.map((_, i) => {
    const s = i * LINE_STEP;
    const sideways = (line.speed(s) ** 2 * Math.abs(line.curvature(s))) / (car.grip * 9.81);
    return 0.3 + 0.7 * Math.min(1, Math.max(sideways, skids[i]!));
  });
  return { offset, rubber, skids };
}
