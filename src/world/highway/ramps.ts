import { BufferAttribute, BufferGeometry } from 'three';
import type { Track } from '../../core/track';
import type { CrossSection } from './section';

/** Height of the road on a bridge above the motorway. */
export const DECK_TOP = 8.15;
/** Half the width of a bridge along the motorway. */
const DECK_HALF = 6.2;
/** Services are this long either side of their middle. */
export const SERVICE_HALF = 150;
/** Offset of the services' forecourt from the furthest paved edge. */
export const SERVICE_EDGE = 26;
/** Pavement of a ramp either side of the middle of its lane. */
const LEFT = 2.8;
const RIGHT = 3.3;

const smooth = (from: number, to: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/** A ramp from the fifth lane out to a bridge or to services. Entries are exits driven backwards. */
export interface Slip {
  readonly from: number;
  readonly to: number;
  readonly entry: boolean;
  /** Middle of its lane, offset from the centre line of the motorway, and height above the motorway. */
  at(s: number): { readonly x: number; readonly y: number };
}

export interface Junction {
  readonly middle: number;
  readonly service: boolean;
  readonly exit: Slip;
  readonly entry: Slip;
  /** Where the exit lane opens, for signs. */
  readonly opens: number;
}

/** Fifth lanes come in pairs: one that leaves, then one that joins. Between them lies a bridge, or in the longest gap the services. */
export function junctions(track: Track, c: CrossSection): Junction[] {
  const half = c.rightMost - c.laneWidth / 2;
  const changes: number[] = [];
  for (let s = 4, open = track.edge(0, 1) > half; s < track.length; s += 4) {
    const wide = track.edge(s, 1) > half;
    if (wide !== open) changes.push(s);
    open = wide;
  }
  if (changes.length % 4 !== 0) throw new Error(`${track.id}: every exit lane needs an entry lane`);
  const pairs = Array.from({ length: changes.length / 4 }, (_, i) => changes.slice(i * 4, i * 4 + 4) as [number, number, number, number]);
  const longest = Math.max(...pairs.map(([, closes, opens]) => opens - closes));
  const lane = c.rightMost - c.outerShoulder - c.laneWidth / 2;
  return pairs.map(([opens, closes, joins]) => {
    const middle = (closes + joins) / 2;
    const service = joins - closes === longest;
    const stop = service ? SERVICE_HALF : DECK_HALF;
    const out = c.rightMost + (service ? SERVICE_EDGE + 5 : 46) - lane;
    const slip = (entry: boolean): Slip => {
      const from = entry ? middle + stop : closes - 70;
      const to = entry ? joins + 70 : middle - stop;
      return {
        from, to, entry,
        at(s) {
          const t = Math.min(1, Math.max(0, (entry ? to - s : s - from) / (to - from)));
          return { x: lane + out * smooth(0, 1, t), y: service ? 0 : DECK_TOP * smooth(0.3, 1, t) };
        },
      };
    };
    return { middle, service, opens, exit: slip(false), entry: slip(true) };
  });
}

/** 0..1: how level the ground on the right has to be here. */
export function levelled(list: readonly Junction[], s: number): number {
  return Math.max(0, ...list.map((j) => smooth(j.exit.from - 110, j.exit.from, s) * (1 - smooth(j.entry.to, j.entry.to + 110, s))));
}

/** Whether a ramp crosses the line of the guard rail here. */
export function railOpen(list: readonly Junction[], track: Track, s: number): boolean {
  return list.some(({ exit, entry }) => [exit, entry].some((slip) => {
    if (s < slip.from || s > slip.to) return false;
    const { x } = slip.at(s);
    const edge = track.edge(s, 1);
    return x + RIGHT > edge + 0.3 && x - LEFT < edge + 1.4;
  }));
}

/** Whether something of this half width at this offset would stand on a ramp. */
export function onRamp(list: readonly Junction[], s: number, x: number, room = 0.6): boolean {
  return list.some(({ exit, entry }) => [exit, entry].some((slip) => {
    if (s < slip.from || s > slip.to) return false;
    const at = slip.at(s).x;
    return x > at - LEFT - room && x < at + RIGHT + room;
  }));
}

interface Corner {
  readonly x: number;
  readonly y: number;
  readonly a: number;
  /** Second value of aRoad, when it is not the same everywhere. */
  readonly b?: number;
}

/** A surface between cross-sections given left to right. z is measured from the first one. */
export function sheet(rows: readonly { readonly s: number; readonly line: readonly Corner[] }[], lanes: number): BufferGeometry {
  const width = rows[0]!.line.length;
  const position: number[] = [];
  const road: number[] = [];
  const index: number[] = [];
  rows.forEach(({ s, line }, r) => {
    for (const p of line) {
      position.push(p.x, p.y, rows[0]!.s - s);
      road.push(p.a, p.b ?? lanes);
    }
    if (r === 0) return;
    for (let c = 0; c < width - 1; c++) {
      const a = (r - 1) * width + c;
      const d = a + width;
      index.push(a, a + 1, d + 1, a, d + 1, d);
    }
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  geometry.setAttribute('aRoad', new BufferAttribute(new Float32Array(road), 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

const STEP = 4;

/** The asphalt of a ramp, and the snow that slopes down from it on both sides. */
export function slipGeometry(track: Track, slip: Slip): { readonly road: BufferGeometry; readonly banks: readonly BufferGeometry[] } {
  const count = Math.max(2, Math.ceil((slip.to - slip.from) / STEP));
  const stations = Array.from({ length: count + 1 }, (_, i) => slip.from + ((slip.to - slip.from) * i) / count);
  const lines = stations.map((s) => {
    const { x, y } = slip.at(s);
    const edge = track.edge(s, 1);
    // Where it still runs beside the motorway, only what sticks out is drawn.
    return { s, x, y, edge, left: Math.max(edge, x - LEFT), right: Math.max(edge, x + RIGHT) };
  });
  const line = 1.8;
  const road = sheet(lines.map(({ s, x, y, left, right }) => ({ s, line: [{ x: left, y, a: left - x + line }, { x: right, y, a: right - x + line }] })), 1);
  const run = (y: number) => 1.4 + 2 * (y + 0.6);
  const right = sheet(lines.map((l) => ({
    s: l.s,
    line: [{ x: l.right, y: l.y, a: 0 }, { x: l.right + 1, y: l.y - 0.05, a: 1.2 }, { x: l.right + run(l.y), y: -0.8, a: 6 }],
  })), 0);
  const left = sheet(lines.map((l) => ({
    s: l.s,
    line: [
      { x: Math.max(l.edge, l.left - run(l.y)), y: l.left - run(l.y) > l.edge ? -0.8 : -0.05, a: 6 },
      { x: Math.max(l.edge, l.left - 1), y: l.left - 1 > l.edge ? l.y - 0.05 : l.y * 0.5, a: 1.2 },
      { x: l.left, y: l.y, a: 0 },
    ],
  })), 0);
  return { road, banks: [left, right] };
}
