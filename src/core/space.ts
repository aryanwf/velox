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
  /** The player's place on the map. */
  x = 0;
  z = 0;
  /**
   * The curve for the shaders, two rows of PATH_SAMPLES texels:
   * x, z, heading, curvature; then height, grade, bank and where the banking ends.
   */
  readonly path = new Float32Array(PATH_SAMPLES * 8);
  /** Straight-street z of the first sample. The others follow every TRACK_STEP towards -z. */
  pathZ = 0;
  /** x, z, heading and height of each stored sample of the lap or route, once more in float64 to take the player's away. */
  private readonly ground: Float64Array;
  /** Curvature, grade, bank and where the banking ends of each: they reach the path as they are. */
  private readonly shape: Float32Array;

  /** Reads the whole track once, so that follow() need not ask it again every frame. */
  constructor(readonly track: Track) {
    const last = track.length / TRACK_STEP;
    this.ground = new Float64Array((last + 1) * 4);
    this.shape = new Float32Array((last + 1) * 4);
    for (let i = 0; i <= last; i++) {
      const p = track.stored(i, A);
      this.ground.set([p.x, p.z, p.heading, p.height], i * 4);
      this.shape.set([p.curvature, p.grade, p.bank, track.halfWidth(i * TRACK_STEP) + BANK_EDGE], i * 4);
    }
  }

  toZ(s: number): number {
    return this.originS - s;
  }

  toS(z: number): number {
    return this.originS - z;
  }

  /** Call once per frame after recentre(). */
  follow(playerS: number): void {
    const { track, path, ground, shape } = this;
    this.pivotZ = this.toZ(playerS);
    const here = track.sample(playerS, HERE);
    this.curvature = here.curvature;
    this.heading = here.heading;
    this.height = here.height;
    this.x = here.x;
    this.z = here.z;
    const sin = Math.sin(here.heading);
    const cos = Math.cos(here.heading);
    const first = Math.floor(playerS / TRACK_STEP) - PATH_BEHIND;
    this.pathZ = this.toZ(first * TRACK_STEP);
    // A circuit starts over at its last sample, one turn further on. A route goes on straight and level past its ends.
    const { closed } = track;
    const last = ground.length / 4 - 1;
    // What the heading gains in a lap: every route starts at 0, and row `last` of a circuit is its start again.
    const turn = closed ? ground[last * 4 + 2]! : 0;
    let lap = closed ? Math.floor(first / last) : 0;
    let index = first - lap * last;
    for (let i = 0; i < PATH_SAMPLES; i++, index++) {
      let at = index;
      let past = 0;
      if (closed) {
        if (index === last) {
          at = index = 0;
          lap++;
        }
      } else if (index < 0 || index > last) {
        at = index < 0 ? 0 : last;
        past = (index - at) * TRACK_STEP;
      }
      const g = at * 4;
      const roadHeading = ground[g + 2]!;
      let x = ground[g]!;
      let z = ground[g + 1]!;
      if (past !== 0) {
        x += Math.sin(roadHeading) * past;
        z -= Math.cos(roadHeading) * past;
      }
      const dx = x - here.x;
      const dz = z - here.z;
      const o = i * 4;
      path[o] = dx * cos + dz * sin;
      path[o + 1] = this.pivotZ - dx * sin + dz * cos;
      path[o + 2] = roadHeading + lap * turn - here.heading;
      path[o + 3] = past === 0 ? shape[g]! : 0;
      const h = o + PATH_SAMPLES * 4;
      path[h] = ground[g + 3]! - here.height;
      path[h + 1] = past === 0 ? shape[g + 1]! : 0;
      path[h + 2] = shape[g + 2]!;
      path[h + 3] = shape[g + 3]!;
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
