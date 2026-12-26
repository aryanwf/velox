import { ORIGIN_STEP } from './config';
import { BANK_EDGE, between, drawnOffset, TRACK_STEP, trackPoint, type Track } from './track';

/** Samples of the curve around the player: 192 m behind and 2.3 km ahead. */
export const PATH_SAMPLES = 1280;
const PATH_BEHIND = 96;

/**
 * The simulation uses `s`, the distance along the road in float64, and never sees z.
 * Content is built on a straight street with z = -(s - originS), so float32 positions stay small on long drives.
 * place() and the shared vertex shader then lay it along the track.
 *
 * What is drawn is measured in the player's own frame: at the player, forward is -Z and nothing is moved or turned.
 */
export class RoadSpace {
  originS = 0;
  /** Straight-street z of the player. */
  pivotZ = 0;
  /** Curvature at the player, 1/m; + curves right. */
  curvature = 0;
  /** Direction of the road at the player on the map, radians, 0 towards -Z and growing clockwise. */
  heading = 0;
  /** Height of the centre line at the player on the map. What is drawn is measured from here. */
  height = 0;
  /**
   * The curve for the shaders, two rows of PATH_SAMPLES texels:
   * x, z, heading, curvature; then height, grade, bank and where the banking ends.
   */
  readonly path = new Float32Array(PATH_SAMPLES * 8);
  /** Straight-street z of the first sample. The others follow every TRACK_STEP towards -z. */
  pathZ = 0;

  constructor(readonly track: Track) {}

  toZ(s: number): number {
    return this.originS - s;
  }

  toS(z: number): number {
    return this.originS - z;
  }

  /** Call once per frame after recentre(). */
  follow(playerS: number): void {
    const { track, path } = this;
    this.pivotZ = this.toZ(playerS);
    const here = track.sample(playerS, HERE);
    this.curvature = here.curvature;
    this.heading = here.heading;
    this.height = here.height;
    const sin = Math.sin(here.heading);
    const cos = Math.cos(here.heading);
    const first = Math.floor(playerS / TRACK_STEP) - PATH_BEHIND;
    this.pathZ = this.toZ(first * TRACK_STEP);
    for (let i = 0; i < PATH_SAMPLES; i++) {
      const p = track.stored(first + i, A);
      const dx = p.x - here.x;
      const dz = p.z - here.z;
      const o = i * 4;
      path[o] = dx * cos + dz * sin;
      path[o + 1] = this.pivotZ - dx * sin + dz * cos;
      path[o + 2] = p.heading - here.heading;
      path[o + 3] = p.curvature;
      const h = o + PATH_SAMPLES * 4;
      path[h] = p.height - here.height;
      path[h + 1] = p.grade;
      path[h + 2] = p.bank;
      path[h + 3] = track.halfWidth((first + i) * TRACK_STEP) + BANK_EDGE;
    }
  }

  /**
   * Moves a point from the straight street to where it is drawn, as the shaders do for `road` surfaces.
   * Returns the direction of the road there, radians, + is to the right of the player's.
   */
  place(point: { x: number; y: number; z: number }): number {
    const { path } = this;
    const at = (this.pathZ - point.z) / TRACK_STEP;
    const inside = Math.min(PATH_SAMPLES - 1, Math.max(0, at));
    const i = Math.min(PATH_SAMPLES - 2, Math.floor(inside));
    this.read(i, A);
    this.read(i + 1, B);
    const p = between(A, B, inside - i, HERE);
    const past = (at - inside) * TRACK_STEP;
    const sin = Math.sin(p.heading);
    const cos = Math.cos(p.heading);
    const edge = path[(PATH_SAMPLES + i) * 4 + 3]!;
    const x = drawnOffset(point.x, p.curvature);
    point.y += p.height + p.grade * past - Math.tan(p.bank) * Math.min(edge, Math.max(-edge, point.x));
    point.x = p.x + sin * past + cos * x;
    point.z = p.z - cos * past + sin * x;
    return p.heading;
  }

  /** @deprecated Moves x only, which is wrong in real corners. Use place(). */
  bendX(z: number): number {
    const point = { x: 0, y: 0, z };
    this.place(point);
    return point.x;
  }

  /** Returns the z offset to add to cached positions, or 0 when the origin stays put. */
  recentre(playerS: number): number {
    const next = Math.floor(playerS / ORIGIN_STEP) * ORIGIN_STEP;
    const dz = next - this.originS;
    this.originS = next;
    return dz;
  }

  private read(i: number, out: typeof A): void {
    const { path } = this;
    const o = i * 4;
    const h = o + PATH_SAMPLES * 4;
    out.x = path[o]!;
    out.z = path[o + 1]!;
    out.heading = path[o + 2]!;
    out.curvature = path[o + 3]!;
    out.height = path[h]!;
    out.grade = path[h + 1]!;
    out.bank = path[h + 2]!;
  }
}

const A = trackPoint();
const B = trackPoint();
const HERE = trackPoint();
