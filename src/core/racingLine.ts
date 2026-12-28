import type { Track } from './track';

/** What a car can do, as far as a lap plan needs it. Gameplay fills this in per car, tyre and weather. */
export interface LapCar {
  /** Friction coefficient of the tyres on this road. */
  readonly grip: number;
  /** Engine power per mass, W/kg. */
  readonly power: number;
  /** Hardest braking, m/s^2. The tyres may allow less. */
  readonly brakes: number;
  /** Air drag per mass: deceleration is this times speed squared. */
  readonly drag: number;
  /** Downforce per weight: grip grows by this times speed squared. */
  readonly downforce: number;
  /** Metres to keep free beside the middle of the car: half its width and a margin. */
  readonly clearance: number;
}

/** A quick road car on a wet street. */
export const LAP_CAR: LapCar = { grip: 0.85, power: 200, brakes: 10, drag: 0.0006, downforce: 0.00006, clearance: 1.35 };

/** Metres between the edge of the road and the middle of an opponent's car on its line. */
export const RACE_CLEARANCE = 2.2;

/** Where a line runs. That follows from the track and the car's clearance alone, so it can be found ahead of time. */
export type LineShape = Pick<RacingLine, 'offsets' | 'curvatures'>;

/** Shapes found before this visit, by track and clearance. */
const known = new WeakMap<Track, Map<number, LineShape>>();

/** Hands over a shape so that it need not be found again: see bakedLines.ts. */
export function keepShape(track: Track, clearance: number, shape: LineShape): void {
  let shapes = known.get(track);
  if (!shapes) known.set(track, (shapes = new Map()));
  shapes.set(clearance, shape);
}

export const LINE_STEP = 4;
const G = 9.81;
/** Coarse to fine: long, gentle movements settle quickly on few points. Metres between points, and rounds. */
const LEVELS = [[32, 300], [16, 200], [8, 120], [LINE_STEP, 50]] as const;

/** Values in a line of this track. */
export const pointsOn = (track: Track): number => Math.round(track.length / LINE_STEP) + (track.closed ? 0 : 1);

/**
 * The line that asks least of the tyres, and how fast a car can follow it. Offsets and distances are those of the
 * track, so it can be compared with a car's `s` and `x` directly.
 */
export class RacingLine {
  private readonly count: number;
  /** One value per LINE_STEP. */
  readonly offsets: Float32Array;
  readonly curvatures: Float32Array;
  readonly speeds: Float32Array;
  /** Seconds for a lap at full pace, or from a standing start to the end of a point-to-point route. */
  readonly time: number;

  constructor(
    readonly track: Track,
    readonly car: LapCar = LAP_CAR,
    line?: LineShape,
  ) {
    this.count = pointsOn(track);
    const shape = line ?? known.get(track)?.get(car.clearance);
    this.offsets = shape?.offsets ?? this.relax();
    this.curvatures = shape?.curvatures ?? this.bends();
    const { speeds, time } = this.plan();
    this.speeds = speeds;
    this.time = time;
  }

  /** The same line driven by another car: much cheaper than finding it again. */
  for(car: LapCar): RacingLine {
    return new RacingLine(this.track, car, this);
  }

  /** Metres right of the centre line. */
  offset(s: number): number {
    return this.read(this.offsets, s);
  }

  /** Curvature of the line itself, 1/m, + turns right. */
  curvature(s: number): number {
    return this.read(this.curvatures, s);
  }

  /** Fastest speed here from which every bend ahead can still be taken, m/s. */
  speed(s: number): number {
    return this.read(this.speeds, s);
  }

  /** For a coloured braking line: 0 accelerate, up to 1 brake as hard as possible, for a car at this speed. */
  braking(s: number, speed: number): number {
    // The driver needs to see it before the last possible moment.
    const ahead = speed * 0.35;
    const wanted = this.speed(s + ahead);
    if (speed <= wanted) return 0;
    return Math.min(1, (speed * speed - wanted * wanted) / (2 * Math.max(10, ahead) * this.car.brakes) + 0.25);
  }

  private index(i: number): number {
    return this.track.closed ? ((i % this.count) + this.count) % this.count : Math.min(this.count - 1, Math.max(0, i));
  }

  private read(list: Float32Array, s: number): number {
    const at = s / LINE_STEP;
    const i = Math.floor(at);
    const a = list[this.index(i)]!;
    return a + (list[this.index(i + 1)]! - a) * (at - i);
  }

  /** Lets the line straighten itself like a springy strip between the edges of the road, using points on the map. */
  private relax(): Float32Array {
    const { track } = this;
    const { closed } = track;
    let x = new Float32Array(0);
    let coarse = 0;
    for (const [step, rounds] of LEVELS) {
      const n = Math.max(4, Math.round(track.length / step) + (closed ? 0 : 1));
      const h = closed ? track.length / n : track.length / (n - 1);
      // Two points more at both ends: the other side of the seam, or the road running on straight.
      const px = new Float64Array(n + 4);
      const pz = new Float64Array(n + 4);
      const rx = new Float64Array(n + 4);
      const rz = new Float64Array(n + 4);
      const low = new Float32Array(n + 4);
      const high = new Float32Array(n + 4);
      const at = new Float32Array(n + 4);
      for (let i = 0; i < n + 4; i++) {
        const s = (i - 2) * h;
        const p = track.sample(s);
        px[i] = p.x;
        pz[i] = p.z;
        rx[i] = Math.cos(p.heading);
        rz[i] = Math.sin(p.heading);
        low[i] = track.edge(s, -1) + this.car.clearance;
        high[i] = track.edge(s, 1) - this.car.clearance;
        if (x.length === 0) continue;
        const from = Math.max(0, s) / coarse;
        const a = Math.floor(from);
        const get = (j: number) => x[closed ? j % x.length : Math.min(x.length - 1, j)]!;
        at[i] = Math.min(high[i]!, Math.max(low[i]!, get(a) + (get(a + 1) - get(a)) * (from - a)));
      }
      // Per point: the direction across the line, how far the point is out of a straight one, and what that weighs.
      const nx = new Float64Array(n + 4);
      const nz = new Float64Array(n + 4);
      const out = new Float64Array(n + 4);
      const weight = new Float64Array(n + 4);
      const X = (i: number) => px[i]! + rx[i]! * at[i]!;
      const Z = (i: number) => pz[i]! + rz[i]! * at[i]!;
      for (let round = 0; round < rounds; round++) {
        if (closed) for (const [to, from] of [[0, n], [1, n + 1], [n + 2, 2], [n + 3, 3]] as const) at[to] = at[from]!;
        for (let i = 1; i < n + 3; i++) {
          const dx = X(i + 1) - X(i - 1);
          const dz = Z(i + 1) - Z(i - 1);
          const l = Math.max(0.2 * h, Math.hypot(dx, dz));
          nx[i] = -dz / l;
          nz[i] = dx / l;
          out[i] = nx[i]! * (X(i - 1) - 2 * X(i) + X(i + 1)) + nz[i]! * (Z(i - 1) - 2 * Z(i) + Z(i + 1));
          // Squared curvature times length, for a step of l / 2.
          weight[i] = ((2 * h) / l) ** 3;
        }
        for (let i = 2; i < n + 2; i++) {
          const before = rx[i]! * nx[i - 1]! + rz[i]! * nz[i - 1]!;
          const here = -2 * (rx[i]! * nx[i]! + rz[i]! * nz[i]!);
          const after = rx[i]! * nx[i + 1]! + rz[i]! * nz[i + 1]!;
          const pull = weight[i - 1]! * out[i - 1]! * before + weight[i]! * out[i]! * here + weight[i + 1]! * out[i + 1]! * after;
          const stiff = weight[i - 1]! * before * before + weight[i]! * here * here + weight[i + 1]! * after * after;
          const moved = Math.min(high[i]!, Math.max(low[i]!, at[i]! - (1.4 * pull) / stiff));
          const d = moved - at[i]!;
          if (d === 0) continue;
          at[i] = moved;
          out[i - 1]! += before * d;
          out[i]! += here * d;
          out[i + 1]! += after * d;
        }
      }
      x = at.slice(2, n + 2);
      coarse = h;
    }
    return x;
  }
  /** Measured on the map from three points of the line, which holds for any bend. */
  private bends(): Float32Array {
    const { track, count, offsets } = this;
    const at = (i: number): [number, number] => {
      const s = i * LINE_STEP;
      const p = track.sample(s);
      // Past the seam of a circuit the map coordinates are those of the lap, so the points still join up.
      const x = offsets[this.index(i)]!;
      return [p.x + Math.cos(p.heading) * x, p.z + Math.sin(p.heading) * x];
    };
    const raw = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const [ax, az] = at(i - 1);
      const [bx, bz] = at(i);
      const [cx, cz] = at(i + 1);
      const cross = (bx - ax) * (cz - bz) - (bz - az) * (cx - bx);
      const sides = Math.hypot(bx - ax, bz - az) * Math.hypot(cx - bx, cz - bz) * Math.hypot(cx - ax, cz - az);
      raw[i] = sides > 1e-6 ? (2 * cross) / sides : 0;
    }
    return raw.map((v, i) => (raw[this.index(i - 1)]! + 2 * v + raw[this.index(i + 1)]!) / 4);
  }

  private plan(): { speeds: Float32Array; time: number } {
    const { track, car, count, curvatures } = this;
    const speeds = new Float32Array(count);
    const length = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const k = Math.abs(curvatures[i]!);
      // v^2 k = grip (g + downforce v^2 g)
      const spare = k - car.grip * car.downforce * G;
      speeds[i] = spare > 1e-6 ? Math.min(120, Math.sqrt((car.grip * G) / spare)) : 120;
      length[i] = LINE_STEP * (1 - this.offsets[i]! * track.curvature(i * LINE_STEP));
    }
    /** What the tyres have left for braking or driving while cornering. */
    const left = (i: number, v: number) => {
      const most = car.grip * G * (1 + car.downforce * v * v);
      const side = v * v * Math.abs(curvatures[i]!);
      return Math.sqrt(Math.max(0, most * most - side * side));
    };
    if (!track.closed) speeds[0] = Math.min(speeds[0]!, 1);
    // A circuit needs a second lap, so that the start line feels the bends on both sides of it.
    const steps = track.closed ? 2 * count : count - 1;
    for (let n = 0; n < steps; n++) {
      const i = n % count;
      const j = this.index(i + 1);
      const v = speeds[i]!;
      const push = Math.min(left(i, v), car.power / Math.max(3, v)) - car.drag * v * v;
      speeds[j] = Math.min(speeds[j]!, Math.sqrt(Math.max(1, v * v + 2 * push * length[i]!)));
    }
    for (let n = steps; n > 0; n--) {
      const i = n % count;
      const j = this.index(i - 1);
      if (!track.closed && i === 0) continue;
      const v = speeds[i]!;
      const pull = Math.min(left(i, v), car.brakes) + car.drag * v * v;
      speeds[j] = Math.min(speeds[j]!, Math.sqrt(v * v + 2 * pull * length[j]!));
    }
    let time = 0;
    for (let i = 0; i < (track.closed ? count : count - 1); i++) time += length[i]! / Math.max(1, (speeds[i]! + speeds[this.index(i + 1)]!) / 2);
    return { speeds, time };
  }
}

const lines = new WeakMap<Track, RacingLine>();

/** The line of a track for LAP_CAR, found once. Use `.for(car)` for another car. */
export function racingLine(track: Track): RacingLine {
  let line = lines.get(track);
  if (!line) lines.set(track, (line = new RacingLine(track)));
  return line;
}
