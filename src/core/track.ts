import { CHUNK_LENGTH, ROAD } from './config';

/**
 * A route as curvature along its length. Everything on it is given as distance `s` and offset `x` (+ is right).
 * In plan, heading 0 runs towards -Z and grows clockwise, so + curvature turns right.
 */

/** Each map has its own world, sky, lighting and ground. */
export type MapId = 'city' | 'snow' | 'highway';

export type SurfaceKind = 'asphalt' | 'wetAsphalt' | 'puddle' | 'pavement' | 'packedSnow' | 'ice' | 'deepSnow';

export interface SurfaceType {
  /** Metres a wheel sinks in at rest. */
  readonly soft: number;
  /** Whether a slide throws up spray or snow, and leaves a track. */
  readonly loose: boolean;
}

/** What a surface is like to look at. Grip and drag per surface are in Gameplay's tyre model. */
export const SURFACES: Readonly<Record<SurfaceKind, SurfaceType>> = {
  asphalt: { soft: 0, loose: false },
  wetAsphalt: { soft: 0, loose: true },
  puddle: { soft: 0, loose: true },
  pavement: { soft: 0, loose: false },
  packedSnow: { soft: 0.01, loose: true },
  ice: { soft: 0, loose: false },
  deepSnow: { soft: 0.12, loose: true },
};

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
  /** Lanes in the direction of travel. Fewer than the track's own close on the right. */
  readonly lanes?: number;
  /** Metres gained from start to end, for climbs, crests and dips. The easing rounds them off. */
  readonly climb?: number;
  /** Radians the road leans into a bend, + lowers its right side. */
  readonly bank?: number;
  /** The road itself. Left out: that of the track. */
  readonly surface?: SurfaceKind;
}

export interface TrackDefinition {
  readonly id: string;
  readonly name: string;
  readonly map: MapId;
  readonly closed: boolean;
  readonly segments: readonly TrackSegment[];
  readonly halfWidth?: number;
  /** Most lanes in the direction of travel anywhere on the route. With this, the edges follow from the lanes. */
  readonly lanes?: number;
  readonly laneWidth?: number;
  /** Paved strip outside the lanes, metres. */
  readonly shoulderWidth?: number;
  /** The strip on the left, beside the median. Left out: the same. */
  readonly innerShoulder?: number;
  /** A second carriageway on the left, towards the player, behind a strip nobody drives on. */
  readonly oncoming?: { readonly lanes: number; readonly median: number };
  /** Road, and the ground beside it. */
  readonly surface?: SurfaceKind;
  readonly shoulder?: SurfaceKind;
  /** Metres past the kerb that a car can drive on before something solid stops it. */
  readonly runoff?: number;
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
  /** Of the centre line, metres. */
  height: number;
  /** Metres gained per metre. */
  grade: number;
  /** Radians, + lowers the right side. */
  bank: number;
}

export const trackPoint = (): TrackPoint => ({ x: 0, z: 0, heading: 0, curvature: 0, height: 0, grade: 0, bank: 0 });

export interface SurfaceSample {
  /** Metres, on the same scale as TrackPoint.height: slope, banking and kerb included. */
  height: number;
  /** Unit vector: right, up, forward along the road. */
  readonly normal: [right: number, up: number, forward: number];
  /** 0..1 how wet the road is in general, and how deep the standing water is right here. */
  wet: number;
  water: number;
  /** Curvature of the centre line, 1/m. */
  curvature: number;
  kind: SurfaceKind;
}

/**
 * What a map lays on top of the route, such as snow banks. Set by the map while it loads; without one the ground is plain.
 * `s` arrives as driven: on a circuit the map has to call track.wrap(s). Tracks are kept, so a map that unloads without
 * a new page sets track.relief back to null.
 */
export interface Relief {
  /** Metres that a wheel stands above the road at the same s. 0 on the road itself. */
  height(s: number, x: number): number;
  /** What lies there, or null for what the route says. */
  kind(s: number, x: number): SurfaceKind | null;
}

/** Where one place on the track lies, seen from another. */
export interface Relative {
  /** Metres along and to the right of the road's direction at the first place. */
  ahead: number;
  right: number;
  /** Direction of the road at the second place compared with the first, radians, + is to the right. */
  turn: number;
}

/** Metres between stored samples. Shaders read the same samples. */
export const TRACK_STEP = 2;
const FINE = 8;
/** `((a % n) + n) % n` to the last bit, for n > 0, without its divisions where a sum does: it is asked all the time. */
export const mod = (a: number, n: number) => {
  const rest = a >= 0 && a < n ? a : a % n;
  const up = rest + n;
  return rest >= 0 && up < 2 * n ? up - n : up % n;
};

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
  out.height = h00 * a.height + h10 * a.grade + h01 * b.height + h11 * b.grade;
  out.grade = a.grade + (b.grade - a.grade) * t;
  out.bank = a.bank + (b.bank - a.bank) * t;
  out.x = x;
  out.z = z;
  out.heading = heading;
  return out;
}

interface Layout {
  readonly lengths: readonly number[];
  readonly total: number;
}

/** One value per segment, blended over the easing at each joint. */
function profile(
  segments: readonly TrackSegment[],
  layout: Layout,
  closed: boolean,
  value: (segment: TrackSegment, length: number) => number,
): (s: number) => number {
  const { lengths, total } = layout;
  const k = segments.map((g, i) => value(g, lengths[i]!));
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
  let i = 0;
  return (at) => {
    const here = closed ? mod(at, total) : at;
    // Callers walk along the route, so the segment is nearly always the last one or the next.
    while (i > 0 && starts[i]! > here) i--;
    while (i < n - 1 && starts[i + 1]! <= here) i++;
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

const bendOf = (g: TrackSegment) => (g.radius ? 1 / g.radius : 0);

function walk(k: (s: number) => number, total: number, visit?: (i: number, p: TrackPoint) => void, fine = FINE): TrackPoint {
  const p = trackPoint();
  const steps = Math.round(total / TRACK_STEP);
  const h = total / steps / fine;
  for (let i = 0; i <= steps; i++) {
    p.curvature = k(i * fine * h);
    visit?.(i, p);
    if (i === steps) break;
    for (let j = 0; j < fine; j++) {
      const bend = k((i * fine + j + 0.5) * h);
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
  const miss = (fine: number) => {
    const total = sum();
    const end = walk(profile(def.segments, { lengths, total }, true, bendOf), total, undefined, fine);
    return [end.x, end.z, total - target];
  };
  // Rough steps until it nearly closes, then the ones the route is built with.
  let columns: number[][] = [];
  for (let round = 0; round < 24; round++) {
    const fine = round < 14 ? 1 : FINE;
    const at = miss(fine);
    if (Math.hypot(...at) < (fine === FINE ? 2e-4 : 1e-6)) {
      if (fine === FINE) break;
      round = 13;
      continue;
    }
    // Least change: J^T (J J^T)^-1 miss, with J measured.
    if (round % 5 === 0 && fine === 1) columns = straights.map((i) => {
      lengths[i]! += 0.5;
      const moved = miss(1);
      lengths[i]! -= 0.5;
      return moved.map((v, r) => (v - at[r]!) / 0.5);
    });
    const m = [0, 1, 2].map((r) => [...[0, 1, 2].map((c) => columns.reduce((a, j) => a + j[r]! * j[c]!, 0)), at[r]!]);
    const y = solve(m);
    straights.forEach((i, n) => (lengths[i]! -= columns[n]!.reduce((a, v, r) => a + v * y[r]!, 0)));
  }
  if (Math.hypot(...miss(FINE)) > 1e-3 || straights.some((i) => lengths[i]! < 4)) throw new Error(`${def.id}: does not close, off by ${miss(FINE).map((v) => v.toFixed(1)).join(', ')} with straights of ${straights.map((i) => lengths[i]!.toFixed(0)).join(', ')} m`);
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
  relief: Relief | null = null;
  readonly id: string;
  readonly name: string;
  readonly map: MapId;
  readonly closed: boolean;
  /** Metres: one lap, or start to finish. Always a whole number of chunks. */
  readonly length: number;
  readonly corners: readonly Corner[];
  readonly checkpoints: readonly number[];
  /** Metres past the kerb to the barrier, or to the trees. */
  readonly runoff: number;
  private readonly plan: { lanes: number; laneWidth: number; shoulderWidth: number; innerShoulder: number } | null;
  private readonly oncoming: { lanes: number; median: number } | null;
  /** Lanes open at each stored sample; whole numbers except where one closes. */
  private readonly open: Float32Array;
  private readonly defaults: { halfWidth: number; surface: SurfaceKind; shoulder: SurfaceKind };
  private readonly points: readonly TrackPoint[];
  private readonly starts: readonly number[];
  private readonly segments: readonly TrackSegment[];
  private readonly rooms: readonly [Float32Array, Float32Array];
  /** Angle gained per lap, so that heading never jumps. */
  private readonly turn: number;

  constructor(def: TrackDefinition) {
    this.id = def.id;
    this.name = def.name;
    this.map = def.map;
    this.closed = def.closed;
    this.runoff = def.runoff ?? 0.45;
    this.defaults = { halfWidth: def.halfWidth ?? ROAD.halfWidth, surface: def.surface ?? 'asphalt', shoulder: def.shoulder ?? 'pavement' };
    this.segments = def.segments;
    const layout = fit(def);
    this.length = layout.total;
    let s = 0;
    this.starts = layout.lengths.map((l) => (s += l) - l);
    this.plan = def.lanes ? { lanes: def.lanes, laneWidth: def.laneWidth ?? 3.6, shoulderWidth: def.shoulderWidth ?? 2.5, innerShoulder: def.innerShoulder ?? def.shoulderWidth ?? 2.5 } : null;
    this.oncoming = def.oncoming ?? null;
    const lanes = profile(def.segments, layout, def.closed, (g) => g.lanes ?? def.lanes ?? 0);
    this.open = Float32Array.from({ length: Math.round(layout.total / TRACK_STEP) + 1 }, (_, i) => lanes(i * TRACK_STEP));
    const points: TrackPoint[] = [];
    const grade = profile(def.segments, layout, def.closed, (g, length) => (g.climb ?? 0) / length);
    const bank = profile(def.segments, layout, def.closed, (g) => g.bank ?? 0);
    let height = 0;
    this.turn = walk(profile(def.segments, layout, def.closed, bendOf), layout.total, (i, p) => {
      const at = i * TRACK_STEP;
      if (i > 0) for (let j = 0; j < FINE; j++) height += (grade(at - TRACK_STEP + ((j + 0.5) * TRACK_STEP) / FINE) * TRACK_STEP) / FINE;
      points.push({ ...p, height, grade: grade(at), bank: bank(at) });
    }).heading;
    if (def.closed && Math.abs(height) > 0.01) throw new Error(`${def.id}: a lap climbs ${height.toFixed(2)} m, needs 0`);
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
      // Field by field: Object.assign would make a new number for each, thousands of times a frame.
      const point = this.points[mod(index, n)]!;
      out.x = point.x;
      out.z = point.z;
      out.heading = point.heading + Math.floor(index / n) * this.turn;
      out.curvature = point.curvature;
      out.height = point.height;
      out.grade = point.grade;
      out.bank = point.bank;
      return out;
    }
    const end = this.points[Math.min(n, Math.max(0, index))]!;
    const past = index < 0 ? index * TRACK_STEP : index > n ? (index - n) * TRACK_STEP : 0;
    out.x = end.x + Math.sin(end.heading) * past;
    out.z = end.z - Math.cos(end.heading) * past;
    out.heading = end.heading;
    out.curvature = past === 0 ? end.curvature : 0;
    out.height = end.height;
    out.grade = past === 0 ? end.grade : 0;
    out.bank = end.bank;
    return out;
  }

  sample(s: number, out: TrackPoint = trackPoint()): TrackPoint {
    const at = s / TRACK_STEP;
    const i = Math.floor(at);
    return between(this.stored(i, A), this.stored(i + 1, B), at - i, out);
  }

  /**
   * True position of `to` seen from `from`, bends included. On a circuit it does not matter how many laps lie between
   * them. For places near each other: contacts, slipstream, a car alongside.
   */
  relative(from: { readonly s: number; readonly x: number }, to: { readonly s: number; readonly x: number }, out: Relative): Relative {
    const a = this.sample(from.s, P);
    const { x, z, heading } = a;
    const sin = Math.sin(heading);
    const cos = Math.cos(heading);
    const b = this.sample(to.s, P);
    const dx = b.x + Math.cos(b.heading) * to.x - x - cos * from.x;
    const dz = b.z + Math.sin(b.heading) * to.x - z - sin * from.x;
    out.ahead = dx * sin - dz * cos;
    out.right = dx * cos + dz * sin;
    const turn = b.heading - heading;
    out.turn = turn - 2 * Math.PI * Math.round(turn / (2 * Math.PI));
    return out;
  }

  curvature(s: number): number {
    const at = s / TRACK_STEP;
    const i = Math.floor(at);
    const a = this.stored(i, A).curvature;
    return a + (this.stored(i + 1, B).curvature - a) * (at - i);
  }

  /** As sample(s).grade, without working out where that is. */
  grade(s: number): number {
    const at = s / TRACK_STEP;
    const i = Math.floor(at);
    const a = this.stored(i, A).grade;
    return a + (this.stored(i + 1, B).grade - a) * (at - i);
  }

  /** The same for sample(s).bank. */
  banking(s: number): number {
    const at = s / TRACK_STEP;
    const i = Math.floor(at);
    const a = this.stored(i, A).bank;
    return a + (this.stored(i + 1, B).bank - a) * (at - i);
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

  /** Distance from the centre line to the further edge of the road. */
  halfWidth(s: number): number {
    if (this.plan) return (this.plan.lanes / 2) * this.plan.laneWidth + this.plan.shoulderWidth;
    return this.segment(s).halfWidth ?? this.defaults.halfWidth;
  }

  /** Offset of the edge of the paved road on one side. Negative on the left. */
  edge(s: number, side: -1 | 1): number {
    if (!this.plan) return side * this.halfWidth(s);
    const { lanes, laneWidth, shoulderWidth, innerShoulder } = this.plan;
    const left = (-lanes / 2) * laneWidth;
    if (side < 0) return left - innerShoulder;
    const i = Math.round(this.wrap(s) / TRACK_STEP);
    return left + this.open[Math.min(this.open.length - 1, Math.max(0, i))]! * laneWidth + shoulderWidth;
  }

  /** Offset of the solid line at the edge of the marked lanes, on the right also while a lane opens or closes. */
  line(s: number, side: -1 | 1): number {
    if (!this.plan) return this.edge(s, side);
    const { lanes, laneWidth } = this.plan;
    const left = (-lanes / 2) * laneWidth;
    if (side < 0) return left;
    return left + this.open[Math.min(this.open.length - 1, Math.max(0, Math.round(this.wrap(s) / TRACK_STEP)))]! * laneWidth;
  }

  /** Centres of the lanes that are open here, left to right. */
  lanes(s: number): readonly number[] {
    if (!this.plan) return ROAD.lanes;
    const { lanes, laneWidth } = this.plan;
    const open = Math.floor(this.open[Math.min(this.open.length - 1, Math.max(0, Math.round(this.wrap(s) / TRACK_STEP)))]! + 1e-3);
    return Array.from({ length: open }, (_, i) => (i + 0.5 - lanes / 2) * laneWidth);
  }

  /** Centres of the lanes of the other carriageway, nearest first; its traffic drives towards smaller s. */
  oncomingLanes(): readonly number[] {
    if (!this.oncoming || !this.plan) return [];
    const { laneWidth, innerShoulder } = this.plan;
    const inner = this.edge(0, -1) - this.oncoming.median - innerShoulder;
    return Array.from({ length: this.oncoming.lanes }, (_, i) => inner - (i + 0.5) * laneWidth);
  }

  /** Whether the offset lies on the other carriageway. */
  private opposite(x: number): boolean {
    if (!this.oncoming || !this.plan) return false;
    const inner = this.edge(0, -1) - this.oncoming.median;
    return x <= inner && x >= inner - this.oncoming.lanes * this.plan.laneWidth - this.plan.shoulderWidth - this.plan.innerShoulder;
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

  /** Height of the ground beside and on the road. Banking ends BANK_EDGE past the kerb; from there the ground is level. */
  height(s: number, x: number): number {
    const p = this.sample(s, P);
    const half = this.halfWidth(s);
    return p.height - Math.tan(p.bank) * Math.min(half + BANK_EDGE, Math.max(-half - BANK_EDGE, x)) + this.kerb(s, x) + (this.relief?.height(s, x) ?? 0);
  }

  /** What the route has laid at a place, under whatever a map lays on top. */
  private laid(s: number, x: number): SurfaceKind {
    const paved = (x >= this.edge(s, -1) && x <= this.edge(s, 1)) || this.opposite(x);
    return !paved ? this.defaults.shoulder : (this.segment(s).surface ?? this.defaults.surface);
  }

  /** What lies there on a dry day: all that surface() would say about it, for those who need nothing else. */
  kind(s: number, x: number): SurfaceKind {
    return this.relief?.kind(s, x) ?? this.laid(s, x);
  }

  /** What a wheel stands on. `water` is 0..1 standing water, `wet` 0..1 how wet the road is in general. */
  surface(s: number, x: number, out: SurfaceSample, water = 0, wet = 0): SurfaceSample {
    const half = this.halfWidth(s);
    out.kind = this.laid(s, x);
    out.wet = wet;
    out.water = water;
    if (out.kind === 'asphalt') out.kind = water > 0.5 ? 'puddle' : wet > 0.3 ? 'wetAsphalt' : 'asphalt';
    const kerb = this.kerb(s, x);
    let slope = (this.kerb(s, x + 0.01) - kerb) / 0.01;
    let raised = 0;
    let along = 0;
    if (this.relief) {
      const { relief } = this;
      out.kind = relief.kind(s, x) ?? out.kind;
      raised = relief.height(s, x);
      slope += (relief.height(s, x + 0.1) - relief.height(s, x - 0.1)) / 0.2;
      along = (relief.height(s + 0.1, x) - relief.height(s - 0.1, x)) / 0.2;
    }
    const p = this.sample(s, P);
    const banked = Math.abs(x) < half + BANK_EDGE ? Math.tan(p.bank) : 0;
    out.height = p.height - Math.tan(p.bank) * Math.min(half + BANK_EDGE, Math.max(-half - BANK_EDGE, x)) + kerb + raised;
    const l = Math.hypot(slope - banked, 1, p.grade + along);
    out.normal[0] = (banked - slope) / l;
    out.normal[1] = 1 / l;
    out.normal[2] = -(p.grade + along) / l;
    out.curvature = p.curvature;
    return out;
  }

  /** Only the city has kerbs. */
  private kerb(s: number, x: number): number {
    if (this.map !== 'city') return 0;
    const step = Math.min(1, Math.max(0, (Math.abs(x) - this.halfWidth(s)) / KERB_RAMP));
    return ROAD.kerbHeight * step * step * (3 - 2 * step);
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
        // So far away that the next ones cannot matter either.
        const skip = Math.floor((Math.hypot(q.x - p.x, q.z - p.z) - 480) / ROOM_STEP);
        if (skip > 0) {
          j += skip - 1;
          continue;
        }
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
/** surfaces.ts repeats this in GLSL. */
export const BANK_EDGE = 2;
const A = trackPoint();
const B = trackPoint();
const P = trackPoint();
