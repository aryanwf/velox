import { Rng } from './rng';
import { speedCameras } from './speedCameras';
import type { Track } from './track';
import { TRAFFIC_SPECS } from './vehicleSpecs';

/**
 * What the motorway has beyond its solid lines: loose grit, and on the outer shoulder broken-down vehicles and short
 * works. Gameplay collides with it and the map draws it, both from here.
 */

/** Metres within the lap. The map builds the tunnel here. */
export const TUNNEL_SPAN = { from: 8810, to: 9290 } as const;

/**
 * Metres that a car's side may reach over a solid line before the grit is felt, and from which it is felt in full.
 * Beside the median it is full sooner: the lane there holds no lorries, so a car gets past with less of it outside.
 */
const GRIT_FROM = 0.2;
const GRIT_FULL = 1.1;
const GRIT_FULL_MEDIAN = 0.9;

/** Whether an offset is on the side of the median, where the grit holds harder. */
export const besideMedian = (x: number): boolean => x < 0;

/** Metres by which a car reaches over the solid line on either side; negative inside them, -Infinity off the motorway. */
export function overLine(track: Track, s: number, x: number, halfWidth: number): number {
  if (track.map !== 'highway') return -Infinity;
  return Math.max(x + halfWidth - track.line(s, 1), track.line(s, -1) - (x - halfWidth));
}

/** 0 on the lanes .. 1 in the grit. */
export const gritShare = (track: Track, s: number, x: number, halfWidth: number): number =>
  Math.min(1, Math.max(0, (overLine(track, s, x, halfWidth) - GRIT_FROM) / ((besideMedian(x) ? GRIT_FULL_MEDIAN : GRIT_FULL) - GRIT_FROM)));

/** A works zone: cones lead in from the wall, run along the shoulder, and lead back. Metres. */
export const WORKS = { taper: 30, run: 36, close: 9 } as const;
const WORKS_LENGTH = WORKS.taper + WORKS.run + WORKS.close;
/** Metres between two cones, or a little more or less to fit the line. */
const CONE_SPACING = 3;
/** The board with the arrow: metres before the run of cones ends its way out, and half its length and width. */
const BOARD = { early: 4, halfLength: 0.2, halfWidth: 1.05 } as const;
/** Metres from the solid line to the run of cones, and from the barrier to their first and last one. */
const CONES_OUT = 0.65;
const CONES_IN = 0.2;
/** Metres before a works zone at which its warning plate stands. */
export const WARNING = 150;

export interface ShoulderVehicle {
  readonly s: number;
  readonly x: number;
  readonly yaw: number;
  /** Index into TRAFFIC_SPECS. */
  readonly type: number;
  readonly variant: number;
}

/** A box on the road: s of its middle, offset, and half its length and width. */
export interface ShoulderBox {
  readonly s: number;
  readonly x: number;
  readonly halfLength: number;
  readonly halfWidth: number;
}

export interface Cone {
  /** Its place in `shoulderCones`. */
  readonly id: number;
  /** Metres within the lap, and across the road. */
  readonly s: number;
  readonly x: number;
  /** The board and the vehicle of its works, which a flying cone does not go through. */
  readonly solid: readonly ShoulderBox[];
}

export interface ShoulderSite {
  readonly kind: 'breakdown' | 'works';
  /** Metres within the lap where it begins and ends. */
  readonly from: number;
  readonly to: number;
  /** The box around everything that stands there, which drivers and cameras look at. */
  readonly box: ShoulderBox;
  /** What no car gets through: the vehicle, and at works the board with the arrow before it. */
  readonly solid: readonly ShoulderBox[];
  readonly vehicle: ShoulderVehicle;
  /** The line along which the cones of a works zone stand, as its corners, [s, x]. */
  readonly fence: readonly (readonly [number, number])[];
  /** The cones along that line, which give way to whoever hits them. */
  readonly cones: readonly Cone[];
}

const type = (name: string) => TRAFFIC_SPECS.findIndex((spec) => spec.name === name);
/** Who breaks down: often a sedan or a lorry. */
const BROKEN = ['rustbucket', 'rustbucket', 'sedan', 'coupe', 'coupe', 'suv', 'suv', 'van', 'van', 'pickup', 'lorry', 'lorry'];

/** Metres between two sites, where nothing else is in the way. */
const GAP = [250, 650] as const;
/** Metres on both sides of the start line that stay free, for the start and the grid. */
const START_FREE = [700, 300] as const;

/** Whether the shoulder runs beside the lanes as usual, with nothing on or above it, over a stretch of the lap. */
function free(track: Track, from: number, to: number, ramps: readonly (readonly [number, number])[]): boolean {
  if (from < START_FREE[0] || to > track.length - START_FREE[1]) return false;
  if (to > TUNNEL_SPAN.from - 150 && from < TUNNEL_SPAN.to + 150) return false;
  if (speedCameras(track.id).some((at) => to > at - 200 && from < at + 100)) return false;
  if (ramps.some(([a, b]) => to > a && from < b)) return false;
  const usual = track.edge(0, 1);
  for (let s = from; s <= to; s += 4) if (Math.abs(track.edge(s, 1) - usual) > 0.01) return false;
  return true;
}

/** The stretches with exit lanes, their ramps and what lies between them: the fifth lanes come in pairs. */
function rampStretches(track: Track): [number, number][] {
  const half = track.halfWidth(0) - 3;
  const changes: number[] = [];
  for (let s = 4, open = track.edge(0, 1) > half; s < track.length; s += 4) {
    const wide = track.edge(s, 1) > half;
    if (wide !== open) changes.push(s);
    open = wide;
  }
  return Array.from({ length: Math.floor(changes.length / 4) }, (_, i) => [changes[i * 4]! - 150, changes[i * 4 + 3]! + 150]);
}

function layOut(track: Track): ShoulderSite[] {
  if (track.map !== 'highway') return [];
  // From the track alone, so that every run and every lap has the same road.
  const rng = new Rng([...track.id].reduce((seed, letter) => seed * 31 + letter.charCodeAt(0), 7) >>> 0).fork('shoulder');
  const ramps = rampStretches(track);
  const sites: ShoulderSite[] = [];
  let placed = 0;
  let s = START_FREE[0] + rng.range(0, 200);
  while (s < track.length - START_FREE[1]) {
    const works = sites.length % 5 === 2;
    const name = works ? 'truck' : BROKEN[Math.floor(rng.next() * BROKEN.length)]!;
    const spec = TRAFFIC_SPECS[type(name)]!;
    const length = works ? WORKS_LENGTH : spec.length;
    if (!free(track, s - (works ? WARNING + 10 : 40), s + length + 40, ramps)) {
      s += 20;
      continue;
    }
    const wall = track.edge(s, 1) + track.runoff;
    const line = track.line(s, 1);
    if (works) {
      const inner = line + CONES_OUT;
      const outer = wall - CONES_IN;
      const vehicle = { s: s + WORKS.taper + 18, x: wall - spec.width / 2 - 0.2, yaw: 0, type: type(name), variant: rng.next() };
      const fence = [[s, outer], [s + WORKS.taper, inner], [s + WORKS.taper + WORKS.run, inner], [s + length, outer]] as const;
      const solid = [
        { s: s + WORKS.taper - BOARD.early, x: vehicle.x + 0.05, halfLength: BOARD.halfLength, halfWidth: BOARD.halfWidth },
        { s: vehicle.s, x: vehicle.x, halfLength: spec.length / 2, halfWidth: spec.width / 2 },
      ];
      const cones = conesAlong(fence, placed, solid);
      placed += cones.length;
      sites.push({
        kind: 'works',
        from: s,
        to: s + length,
        box: { s: s + length / 2, x: (inner - CONES_IN + wall) / 2, halfLength: length / 2, halfWidth: (wall - inner + CONES_IN) / 2 },
        solid,
        vehicle,
        fence,
        cones,
      });
    } else {
      // Halfway out on the shoulder, clear of the lane even for a lorry.
      const x = Math.min(wall - spec.width / 2 - 0.3, line + 0.55 + spec.width / 2 + rng.range(0, 0.2));
      const vehicle = { s: s + length / 2, x, yaw: length > 8 ? 0 : rng.range(-0.015, 0.015), type: type(name), variant: rng.next() };
      const box = { s: vehicle.s, x, halfLength: length / 2, halfWidth: spec.width / 2 };
      sites.push({ kind: 'breakdown', from: s, to: s + length, box, solid: [box], vehicle, fence: [], cones: [] });
    }
    s += length + rng.range(...GAP);
  }
  return sites;
}

/** Cones every few metres along the line, and one at its end. */
function conesAlong(fence: ShoulderSite['fence'], first: number, solid: readonly ShoulderBox[]): Cone[] {
  const cones: Cone[] = [];
  const put = (s: number, x: number) => cones.push({ id: first + cones.length, s, x, solid });
  for (let i = 1; i < fence.length; i++) {
    const [from, left] = fence[i - 1]!;
    const [to, right] = fence[i]!;
    const count = Math.round(Math.hypot(to - from, right - left) / CONE_SPACING);
    for (let k = 0; k < count; k++) put(from + ((to - from) * k) / count, left + ((right - left) * k) / count);
  }
  const [end, edge] = fence[fence.length - 1]!;
  put(end, edge);
  return cones;
}

const laid = new WeakMap<Track, readonly ShoulderSite[]>();

/** What stands on the shoulder of a track, in the order along the lap. Empty off the motorway. */
export function shoulderSites(track: Track): readonly ShoulderSite[] {
  let sites = laid.get(track);
  if (!sites) laid.set(track, (sites = layOut(track)));
  return sites;
}

const placedCones = new WeakMap<Track, readonly Cone[]>();

/** Every cone of a track, by its id. */
export function shoulderCones(track: Track): readonly Cone[] {
  let cones = placedCones.get(track);
  if (!cones) placedCones.set(track, (cones = shoulderSites(track).flatMap((site) => site.cones)));
  return cones;
}

/** Offset of a works zone's cones at `s` within the lap; Infinity beside them. */
export function fenceAt({ fence }: ShoulderSite, s: number): number {
  for (let i = 1; i < fence.length; i++) {
    const [to, x] = fence[i]!;
    const [from, before] = fence[i - 1]!;
    if (s >= from && s <= to) return before + ((x - before) * (s - from)) / (to - from);
  }
  return Infinity;
}
