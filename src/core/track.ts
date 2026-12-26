import { CHUNK_LENGTH, ROAD } from './config';

/**
 * A route as curvature along its length. Everything on it is given as distance `s` and offset `x` (+ is right).
 * In plan, heading 0 runs towards -Z and grows clockwise, so + curvature turns right.
 */

export type District = 'downtown' | 'tunnel' | 'elevated' | 'industrial';

export interface TrackSegment {
  /** Metres along the centre line. For closed tracks the straights are adjusted to make the ends meet. */
  readonly length: number;
  /** Metres to the centre of the bend, + turns right. Leave out for a straight. */
  readonly radius?: number;
  /** Metres over which the previous curvature turns into this one. */
  readonly ease?: number;
  readonly district?: District;
  /** Kerb distance from the centre line. City and the road shader still draw ROAD.halfWidth everywhere. */
  readonly halfWidth?: number;
}

export interface TrackDefinition {
  readonly id: string;
  readonly name: string;
  readonly closed: boolean;
  readonly segments: readonly TrackSegment[];
  /** Metres from the start line. Left out: four, evenly spaced. */
  readonly checkpoints?: readonly number[];
}

/** A bend of 15 degrees or more. */
export interface Corner {
  readonly from: number;
  readonly to: number;
  /** Middle of the tightest part. */
  readonly apex: number;
  /** Radians, + turns right. */
  readonly angle: number;
  /** Tightest radius, metres, always positive. */
  readonly radius: number;
}

export interface TrackPoint {
  x: number;
  z: number;
  heading: number;
  curvature: number;
}

export type SurfaceKind = 'asphalt' | 'pavement';

export interface SurfaceSample {
  /** Metres above the road plane. */
  height: number;
  /** Unit vector: right, up, forward along the road. */
  readonly normal: [right: number, up: number, forward: number];
  /** Share of dry asphalt grip, 0..1, water included. */
  grip: number;
  /** Curvature of the centre line, 1/m. */
  curvature: number;
  kind: SurfaceKind;
}

/** Metres between stored samples. Shaders read the same samples. */
export const TRACK_STEP = 2;
const FINE = 8;
const GRIP: Readonly<Record<SurfaceKind, number>> = { asphalt: 1, pavement: 0.82 };
const mod = (a: number, n: number) => ((a % n) + n) % n;

/** Beyond this share of the radius, the inside of a bend is squeezed. */
const SQUEEZE_FROM = 0.5;
const SQUEEZE_ROOM = 0.45;

/**
 * Offset at which something is drawn. Exact on the road; deep inside a tight bend it is squeezed, so that
 * buildings never pass through the centre of the bend. surfaces.ts repeats this in GLSL.
 */
export function drawnOffset(x: number, curvature: number): number {
  const u = x * curvature;
  if (u <= SQUEEZE_FROM) return x;
  return (SQUEEZE_FROM + SQUEEZE_ROOM * (1 - Math.exp((SQUEEZE_FROM - u) / SQUEEZE_ROOM))) / curvature;
}
export const SQUEEZE = { from: SQUEEZE_FROM, room: SQUEEZE_ROOM } as const;

/** Curve between two stored samples `t` 0..1 apart: position as a Hermite curve, heading from linear curvature. */
export function between(a: TrackPoint, b: TrackPoint, t: number, out: TrackPoint): TrackPoint {
  const t2 = t * t;
  const t3 = t2 * t;
  const h00 = 2 * t3 - 3 * t2 + 1;
  const h01 = 1 - h00;
  const h10 = (t3 - 2 * t2 + t) * TRACK_STEP;
  const h11 = (t3 - t2) * TRACK_STEP;
  const x = h00 * a.x + h10 * Math.sin(a.heading) + h01 * b.x + h11 * Math.sin(b.heading);
  const z = h00 * a.z - h10 * Math.cos(a.heading) + h01 * b.z - h11 * Math.cos(b.heading);
  // Smooth, and exact at both ends whatever rounding the samples carry.
  const heading = a.heading + (b.heading - a.heading) * t + 0.5 * (b.curvature - a.curvature) * (t2 - t) * TRACK_STEP;
  out.curvature = a.curvature + (b.curvature - a.curvature) * t;
  out.x = x;
  out.z = z;
  out.heading = heading;
  return out;
}

interface Layout {
  readonly lengths: readonly number[];
  readonly total: number;
}

function curvatureAt(segments: readonly TrackSegment[], layout: Layout, closed: boolean): (s: number) => number {
  const { lengths, total } = layout;
  const k = segments.map((g) => (g.radius ? 1 / g.radius : 0));
  const starts: number[] = [];
  let s = 0;
  for (const l of lengths) {
    starts.push(s);
    s += l;
  }
  const n = segments.length;
  // Transitions are centred on the joints, which leaves the total angle unchanged.
  const ease = segments.map((g, i) => {
    const before = lengths[(i + n - 1) % n]!;
    return Math.min(g.ease ?? 16, before, lengths[i]!);
  });
  return (at) => {
    const here = closed ? mod(at, total) : at;
    let i = starts.length - 1;
    while (i > 0 && starts[i]! > here) i--;
    const joint = (index: number, d: number): number | null => {
      if (!closed && (index === 0 || index === n)) return null;
      const w = ease[index % n]!;
      if (Math.abs(d) >= w / 2) return null;
      const from = k[(index + n - 1) % n]!;
      const t = d / w + 0.5;
      return from + (k[index % n]! - from) * t;
    };
    return joint(i, here - starts[i]!) ?? joint(i + 1, here - starts[i]! - lengths[i]!) ?? k[i]!;
  };
}

function walk(k: (s: number) => number, total: number, visit?: (i: number, p: TrackPoint) => void): TrackPoint {
  const p: TrackPoint = { x: 0, z: 0, heading: 0, curvature: k(0) };
  const steps = Math.round(total / TRACK_STEP);
  const h = total / steps / FINE;
  for (let i = 0; i <= steps; i++) {
    p.curvature = k(i * FINE * h);
    visit?.(i, p);
    if (i === steps) break;
    for (let j = 0; j < FINE; j++) {
      const bend = k((i * FINE + j + 0.5) * h);
      const middle = p.heading + (bend * h) / 2;
      p.x += Math.sin(middle) * h;
      p.z -= Math.cos(middle) * h;
      p.heading += bend * h;
    }
  }
  return p;
}

/** Lengths that close a circuit and give it a whole number of chunks, changing the straights as little as possible. */
function fit(def: TrackDefinition): Layout {
  const lengths = def.segments.map((g) => g.length);
  const sum = () => lengths.reduce((a, b) => a + b, 0);
  const target = Math.round(sum() / CHUNK_LENGTH) * CHUNK_LENGTH;
  const straights = def.segments.flatMap((g, i) => (g.radius ? [] : [i]));
  if (!def.closed) {
    const last = lengths.length - 1;
    lengths[last] = lengths[last]! + target - sum();
    if (def.segments[last]!.radius || lengths[last]! < 0) throw new Error(`${def.id}: a point-to-point route must end in a straight`);
    return { lengths, total: target };
  }
  const turn = def.segments.reduce((a, g) => a + (g.radius ? g.length / g.radius : 0), 0);
  if (Math.abs(Math.abs(turn) - 2 * Math.PI) > 1e-6) throw new Error(`${def.id}: turns ${((turn * 180) / Math.PI).toFixed(2)} degrees, needs 360`);
  const miss = () => {
    const total = sum();
    const end = walk(curvatureAt(def.segments, { lengths, total }, true), total);
    return [end.x, end.z, total - target];
  };
  for (let round = 0; round < 12; round++) {
    const at = miss();
    if (Math.hypot(...at) < 1e-7) break;
    // Least change: J^T (J J^T)^-1 miss, with J measured.
    const columns = straights.map((i) => {
      lengths[i]! += 0.5;
      const moved = miss();
      lengths[i]! -= 0.5;
      return moved.map((v, r) => (v - at[r]!) / 0.5);
    });
    const m = [0, 1, 2].map((r) => [...[0, 1, 2].map((c) => columns.reduce((a, j) => a + j[r]! * j[c]!, 0)), at[r]!]);
    const y = solve(m);
    straights.forEach((i, n) => (lengths[i]! -= columns[n]!.reduce((a, v, r) => a + v * y[r]!, 0)));
  }
  if (Math.hypot(...miss()) > 1e-4 || straights.some((i) => lengths[i]! < 4)) throw new Error(`${def.id}: does not close, off by ${miss().map((v) => v.toFixed(1)).join(', ')} with straights of ${straights.map((i) => lengths[i]!.toFixed(0)).join(', ')} m`);
  return { lengths, total: target };
}

function solve(m: number[][]): number[] {
  for (let c = 0; c < 3; c++) {
    let pivot = c;
    for (let r = c + 1; r < 3; r++) if (Math.abs(m[r]![c]!) > Math.abs(m[pivot]![c]!)) pivot = r;
    [m[c], m[pivot]] = [m[pivot]!, m[c]!];
    if (Math.abs(m[c]![c]!) < 1e-9) throw new Error('Straights in at least three directions are needed to close a circuit');
    for (let r = 0; r < 3; r++) {
      if (r === c) continue;
      const f = m[r]![c]! / m[c]![c]!;
      for (let i = c; i < 4; i++) m[r]![i]! -= f * m[c]![i]!;
    }
  }
  return [0, 1, 2].map((r) => m[r]![3]! / m[r]![r]!);
}

export class Track {
  readonly id: string;
  readonly name: string;
  readonly closed: boolean;
  /** Metres: one lap, or start to finish. Always a whole number of chunks. */
  readonly length: number;
  readonly corners: readonly Corner[];
  readonly checkpoints: readonly number[];
  private readonly points: readonly TrackPoint[];
  private readonly starts: readonly number[];
  private readonly segments: readonly TrackSegment[];
  private readonly rooms: readonly [Float32Array, Float32Array];
  /** Angle gained per lap, so that heading never jumps. */
  private readonly turn: number;

  constructor(def: TrackDefinition) {
    this.id = def.id;
    this.name = def.name;
    this.closed = def.closed;
    this.segments = def.segments;
    const layout = fit(def);
    this.length = layout.total;
    let s = 0;
    this.starts = layout.lengths.map((l) => (s += l) - l);
    const points: TrackPoint[] = [];
    this.turn = walk(curvatureAt(def.segments, layout, def.closed), layout.total, (_, p) => points.push({ ...p })).heading;
    this.points = points;
    this.corners = this.findCorners();
    this.checkpoints = def.checkpoints ?? [1, 2, 3, 4].map((i) => (this.length * i) / 4);
    this.rooms = [this.measureRoom(-1), this.measureRoom(1)];
  }

  /** Distance within the lap. Point-to-point routes run on straight past both ends. */
  wrap(s: number): number {
    return this.closed ? mod(s, this.length) : s;
  }

  /** Laps completed, 0 on a point-to-point route. */
  lap(s: number): number {
    return this.closed ? Math.floor(s / this.length) : 0;
  }

  /** Same for every lap, so that seeded content repeats. */
  chunk(index: number): number {
    return this.closed ? mod(index, this.length / CHUNK_LENGTH) : index;
  }

  /** Stored sample at a whole multiple of TRACK_STEP. Heading keeps growing over laps; x and z are within the lap. */
  stored(index: number, out: TrackPoint): TrackPoint {
    const n = this.points.length - 1;
    if (this.closed) {
      Object.assign(out, this.points[mod(index, n)]);
      out.heading += Math.floor(index / n) * this.turn;
      return out;
    }
    const end = this.points[Math.min(n, Math.max(0, index))]!;
    const past = index < 0 ? index * TRACK_STEP : index > n ? (index - n) * TRACK_STEP : 0;
    out.x = end.x + Math.sin(end.heading) * past;
    out.z = end.z - Math.cos(end.heading) * past;
    out.heading = end.heading;
    out.curvature = past === 0 ? end.curvature : 0;
    return out;
  }

  sample(s: number, out: TrackPoint = { x: 0, z: 0, heading: 0, curvature: 0 }): TrackPoint {
    const at = s / TRACK_STEP;
    const i = Math.floor(at);
    return between(this.stored(i, A), this.stored(i + 1, B), at - i, out);
  }

  curvature(s: number): number {
    const at = s / TRACK_STEP;
    const i = Math.floor(at);
    const a = this.stored(i, A).curvature;
    return a + (this.stored(i + 1, B).curvature - a) * (at - i);
  }

  /** Metres of centre line covered per metre driven at this offset: more than 1 on the inside of a bend. */
  progress(s: number, x: number): number {
    return 1 / Math.max(0.2, 1 - x * this.curvature(s));
  }

  segment(s: number): TrackSegment {
    const here = this.wrap(s);
    let i = this.starts.length - 1;
    while (i > 0 && this.starts[i]! > here) i--;
    return this.segments[i]!;
  }

  district(s: number): District {
    return this.segment(s).district ?? 'downtown';
  }

  halfWidth(s: number): number {
    return this.segment(s).halfWidth ?? ROAD.halfWidth;
  }

  /**
   * Metres from the centre line that content may use on one side (-1 left, 1 right) before it meets the centre
   * of a bend or another part of the route. Never more than 200.
   */
  room(s: number, side: -1 | 1): number {
    const list = this.rooms[side < 0 ? 0 : 1];
    const i = Math.floor(this.wrap(s) / ROOM_STEP);
    return list[Math.min(list.length - 1, Math.max(0, i))]!;
  }

  /** What a wheel stands on. `water` is 0..1 standing water, `loss` the share of grip it takes at this speed. */
  surface(s: number, x: number, out: SurfaceSample, water = 0, loss = 0.5): SurfaceSample {
    const over = Math.abs(x) - this.halfWidth(s);
    const step = Math.min(1, Math.max(0, over / KERB_RAMP));
    out.kind = over > 0 ? 'pavement' : 'asphalt';
    out.height = ROAD.kerbHeight * step * step * (3 - 2 * step);
    const slope = (-Math.sign(x) * ROAD.kerbHeight * 6 * step * (1 - step)) / KERB_RAMP;
    const l = Math.hypot(slope, 1);
    out.normal[0] = slope / l;
    out.normal[1] = 1 / l;
    out.normal[2] = 0;
    out.grip = GRIP[out.kind] * (1 - loss * water);
    out.curvature = this.curvature(s);
    return out;
  }

  /** Two staggered columns behind the start line, slot 0 in front. `s` is negative: the race starts by crossing 0. */
  gridSlot(slot: number): { s: number; x: number } {
    return { s: -8 - slot * 8, x: slot % 2 === 0 ? -ROAD.laneWidth / 2 : ROAD.laneWidth / 2 };
  }

  private findCorners(): Corner[] {
    const out: Corner[] = [];
    const n = this.points.length - 1;
    const side = (i: number) => {
      const k = this.points[i]!.curvature;
      return Math.abs(k) < 1 / 1500 ? 0 : Math.sign(k);
    };
    for (let i = 0; i < n; ) {
      const sign = side(i);
      let j = i;
      while (j < n && side(j) === sign) j++;
      if (sign !== 0) {
        const part = this.points.slice(i, j);
        const angle = this.points[j]!.heading - this.points[i]!.heading;
        const top = Math.max(...part.map((p) => Math.abs(p.curvature)));
        const tight = part.flatMap((p, k) => (Math.abs(p.curvature) > top * 0.98 ? [k] : []));
        const apex = i + (tight[0]! + tight[tight.length - 1]!) / 2;
        if (Math.abs(angle) >= Math.PI / 12) out.push({ from: i * TRACK_STEP, to: j * TRACK_STEP, apex: apex * TRACK_STEP, angle, radius: 1 / top });
      }
      i = j;
    }
    return out;
  }

  private measureRoom(side: -1 | 1): Float32Array {
    const stride = ROOM_STEP / TRACK_STEP;
    const count = (this.points.length - 1) / stride;
    const out = new Float32Array(count).fill(200);
    for (let i = 0; i < count; i++) {
      const p = this.points[i * stride]!;
      const sin = Math.sin(p.heading);
      const cos = Math.cos(p.heading);
      if (p.curvature * side > 0) out[i] = Math.min(200, 1 / Math.abs(p.curvature));
      for (let j = 0; j < count; j++) {
        const apart = Math.abs(i - j);
        if (Math.min(apart, this.closed ? count - apart : apart) * ROOM_STEP < 48) continue;
        const q = this.points[j * stride]!;
        const across = ((q.x - p.x) * cos + (q.z - p.z) * sin) * side;
        const along = (q.x - p.x) * sin - (q.z - p.z) * cos;
        // Both streets get half of what lies between them.
        if (across > 0 && Math.abs(along) < 24) out[i] = Math.min(out[i]!, across / 2);
      }
    }
    return out;
  }
}

const ROOM_STEP = 8;
const KERB_RAMP = 0.25;
const A: TrackPoint = { x: 0, z: 0, heading: 0, curvature: 0 };
const B: TrackPoint = { x: 0, z: 0, heading: 0, curvature: 0 };
