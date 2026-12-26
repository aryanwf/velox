import { ROAD } from '../core/config';
import type { Corner, Track } from '../core/track';

/** Bends wider than this are taken flat out: no kerbs, no markers and no line worth rubbering in. */
export const RACING_RADIUS = 160;
export const racingCorners = (track: Track): readonly Corner[] => track.corners.filter((c) => c.radius <= RACING_RADIUS);

/** Metres of braking before a corner, from a typical straight-line speed. */
export function brakingDistance(corner: Corner): number {
  const top = 60;
  const through = Math.sqrt(0.9 * 9.81 * corner.radius);
  return Math.min(150, Math.max(25, (top * top - through * through) / (2 * 9)));
}

export const LINE_STEP = 4;

export interface RacingLine {
  /** Offset from the centre line, one value per LINE_STEP. */
  readonly offset: Float32Array;
  /** 0..1, how much rubber lies there. */
  readonly rubber: Float32Array;
  /** 0..1, skid marks: highest where cars brake. */
  readonly skids: Float32Array;
}

/** Outside, apex, outside: the classic line, joined smoothly and mirrored for left-hand bends. */
export function racingLine(track: Track): RacingLine {
  const count = Math.round(track.length / LINE_STEP);
  const offset = new Float32Array(count);
  const rubber = new Float32Array(count).fill(0.3);
  const skids = new Float32Array(count);
  const corners = racingCorners(track);
  if (corners.length === 0) return { offset, rubber: rubber.fill(0.15), skids };

  const edge = ROAD.halfWidth - 1.9;
  const keys: { s: number; x: number }[] = [];
  corners.forEach((c, i) => {
    const inside = Math.sign(c.angle);
    const before = corners[(i + corners.length - 1) % corners.length]!;
    const gapBefore = i > 0 || track.closed ? (c.from - before.to + track.length) % track.length : 1000;
    // With little room between two bends, the exit of one is the entry of the next.
    const wide = Math.min(1, gapBefore / 60);
    if (gapBefore > 25) keys.push({ s: c.from - Math.min(20, gapBefore * 0.3), x: -inside * edge * wide });
    keys.push({ s: c.apex, x: inside * (edge + 0.5) });
    const after = corners[(i + 1) % corners.length]!;
    const gapAfter = i < corners.length - 1 || track.closed ? (after.from - c.to + track.length) % track.length : 1000;
    if (gapAfter > 25) keys.push({ s: c.to + Math.min(25, gapAfter * 0.3), x: -inside * edge * Math.min(1, gapAfter / 60) });
  });
  keys.sort((a, b) => a.s - b.s);

  const first = keys[0]!;
  const last = keys[keys.length - 1]!;
  const loop = track.closed ? [{ s: last.s - track.length, x: last.x }, ...keys, { s: first.s + track.length, x: first.x }] : [{ s: 0, x: 0 }, ...keys, { s: track.length, x: 0 }];
  let k = 0;
  for (let i = 0; i < count; i++) {
    const s = i * LINE_STEP;
    while (k < loop.length - 2 && loop[k + 1]!.s <= s) k++;
    const [a, b] = [loop[k]!, loop[k + 1]!];
    const t = Math.min(1, Math.max(0, (s - a.s) / Math.max(1, b.s - a.s)));
    offset[i] = a.x + (b.x - a.x) * t * t * (3 - 2 * t);
  }
  for (const c of corners) {
    const from = c.from - brakingDistance(c);
    const reach = c.to + 40 - from;
    for (let d = 0; d < reach; d += LINE_STEP) {
      const i = Math.floor((((from + d) % track.length) + track.length) % track.length / LINE_STEP) % count;
      const s = from + d;
      const fade = Math.min(1, d / 30, (reach - d) / 40);
      rubber[i] = Math.max(rubber[i]!, 0.3 + 0.7 * fade);
      if (s < c.apex) skids[i] = Math.max(skids[i]!, Math.min(1, d / 20, (c.apex - s) / 12));
    }
  }
  return { offset, rubber, skids };
}
