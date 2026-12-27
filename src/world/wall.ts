import { CHUNK_LENGTH } from '../core/config';
import { drawnOffset, type Track } from '../core/track';

/**
 * How long a wall really is. Content is laid out in metres of centre line, but in a bend the wall on the
 * outside is longer than that and the one on the inside shorter. The scale changes evenly along one wall,
 * which is close enough where a bend begins or ends halfway.
 */
export interface Wall {
  /** Metres along the front as drawn. */
  readonly real: number;
  /** Drawn metres per laid-out metre in the middle of the wall, and its change per laid-out metre. */
  readonly scale: number;
  readonly slope: number;
  /** Laid-out z of a point `u` drawn metres from the far end (the lowest z). */
  at(u: number): number;
  /** Laid-out length at z of something that should be `size` metres long when drawn. */
  length(z: number, size: number): number;
}

export type FitWall = (side: number, front: number, z: number, width: number) => Wall;

/** The narrowest scale; walls deep inside a tight bend shrink to nearly nothing. */
const LEAST = 0.12;

export const straightWall: FitWall = (_side, _front, z, width) => makeWall(z, width, 1, 0);

export function wallFitter(track: Track | undefined, place: number): FitWall {
  if (!track) return straightWall;
  return (side, front, z, width) => {
    let mean = 0;
    let tilt = 0;
    let spread = 0;
    for (let i = -2; i <= 2; i++) {
      const d = (i / 5) * width;
      const k = track.curvature(place * CHUNK_LENGTH - (z + d));
      const scale = Math.max(LEAST, 1 - k * drawnOffset(side * front, k));
      mean += scale / 5;
      tilt += d * scale;
      spread += d * d;
    }
    const most = (1.6 * (mean - LEAST * 0.5)) / Math.max(1, width);
    return makeWall(z, width, mean, Math.min(most, Math.max(-most, tilt / spread)));
  };
}

function makeWall(z: number, width: number, scale: number, slope: number): Wall {
  const real = scale * width;
  return {
    real,
    scale,
    slope,
    at(u) {
      // u = scale * (d + width / 2) + slope / 2 * (d^2 - width^2 / 4), solved for d.
      const c = real / 2 - (slope * width * width) / 8 - u;
      if (Math.abs(slope) < 1e-6) return z - c / scale;
      return z + (Math.sqrt(Math.max(0, scale * scale - 2 * slope * c)) - scale) / slope;
    },
    length: (at, size) => size / Math.max(LEAST, scale + slope * (at - z)),
  };
}
