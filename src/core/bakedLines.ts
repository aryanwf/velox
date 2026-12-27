import { keepShape, LAP_CAR, pointsOn, RACE_CLEARANCE, RacingLine } from './racingLine';
import type { Track } from './track';

/**
 * Racing lines found by the build (see vite.config.ts), so that a start need not search for them. A file holds, for one
 * track, the offsets and then the curvatures of each car's line, as the float32 numbers the game keeps them in.
 */

/** The cars whose lines a start needs: the one that rubbers in the road, and the opponents. */
const CLEARANCES = [LAP_CAR.clearance, RACE_CLEARANCE];

export function bakeLines(track: Track): Uint8Array {
  const lines = CLEARANCES.map((clearance) => new RacingLine(track, { ...LAP_CAR, clearance }));
  const all = new Float32Array(lines.length * 2 * pointsOn(track));
  lines.flatMap((line) => [line.offsets, line.curvatures]).forEach((values, i) => all.set(values, i * pointsOn(track)));
  return new Uint8Array(all.buffer);
}

/** Takes such a file. False, and nothing is kept, if it does not fit the track: the lines are then found as before. */
export function keepLines(track: Track, file: ArrayBuffer): boolean {
  const points = pointsOn(track);
  if (file.byteLength !== CLEARANCES.length * 2 * points * Float32Array.BYTES_PER_ELEMENT) return false;
  CLEARANCES.forEach((clearance, i) => {
    const at = (part: number) => new Float32Array(file, (i * 2 + part) * points * Float32Array.BYTES_PER_ELEMENT, points);
    keepShape(track, clearance, { offsets: at(0), curvatures: at(1) });
  });
  return true;
}
