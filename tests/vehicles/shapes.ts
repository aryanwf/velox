/** What the tests of the parts built in code ask of a shape. */
import type { BufferGeometry } from 'three';

export type Triangle = readonly number[];

export function triangles(shape: BufferGeometry): Triangle[] {
  const at = shape.getAttribute('position');
  const index = shape.index!;
  return Array.from({ length: index.count / 3 }, (_, t) => [0, 1, 2].flatMap((k) => {
    const i = index.getX(t * 3 + k);
    return [at.getX(i), at.getY(i), at.getZ(i)];
  }));
}

/** Where the triangles are along one axis at a place given by the two others, in their order. */
export function along(list: readonly Triangle[], axis: 0 | 1 | 2, a: number, b: number): number[] {
  const [i, j] = [0, 1, 2].filter((k) => k !== axis) as [number, number];
  const out: number[] = [];
  for (const t of list) {
    const d = (t[3 + j]! - t[6 + j]!) * (t[i]! - t[6 + i]!) + (t[6 + i]! - t[3 + i]!) * (t[j]! - t[6 + j]!);
    if (Math.abs(d) < 1e-12) continue;
    const u = ((t[3 + j]! - t[6 + j]!) * (a - t[6 + i]!) + (t[6 + i]! - t[3 + i]!) * (b - t[6 + j]!)) / d;
    const v = ((t[6 + j]! - t[j]!) * (a - t[6 + i]!) + (t[i]! - t[6 + i]!) * (b - t[6 + j]!)) / d;
    if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
    out.push(u * t[axis]! + v * t[3 + axis]! + (1 - u - v) * t[6 + axis]!);
  }
  return out;
}

export const points = (shape: BufferGeometry) => {
  const at = shape.getAttribute('position');
  const zone = shape.getAttribute('uv1');
  return Array.from({ length: at.count }, (_, i) => ({ x: at.getX(i), y: at.getY(i), z: at.getZ(i), zone: Math.round(zone.getX(i) * 32) }));
};

/** Edges that are not shared by two triangles that run along them in opposite directions. */
export function openEdges(shape: BufferGeometry): number {
  const at = shape.getAttribute('position');
  const place = (i: number) => `${at.getX(i).toFixed(4)} ${at.getY(i).toFixed(4)} ${at.getZ(i).toFixed(4)}`;
  const edges = new Map<string, number>();
  const index = shape.index!;
  for (let i = 0; i < index.count; i += 3) {
    for (let k = 0; k < 3; k++) {
      const [a, b] = [place(index.getX(i + k)), place(index.getX(i + ((k + 1) % 3)))];
      if (a === b) continue;
      edges.set(`${a}|${b}`, (edges.get(`${a}|${b}`) ?? 0) + 1);
      edges.set(`${b}|${a}`, (edges.get(`${b}|${a}`) ?? 0) - 1);
    }
  }
  return [...edges.values()].filter((n) => n !== 0).length;
}

type V = readonly [number, number, number];
const minus = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V, b: V): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const corner = (t: Triangle, k: number): V => [t[k * 3]!, t[k * 3 + 1]!, t[k * 3 + 2]!];

/** The outward direction of a triangle of a closed shape, of length 1. */
export function normal(t: Triangle): V {
  const n = cross(minus(corner(t, 1), corner(t, 0)), minus(corner(t, 2), corner(t, 0)));
  const length = Math.hypot(...n) || 1;
  return [n[0] / length, n[1] / length, n[2] / length];
}

/** Where edges of `list` go through one of `faces`. */
export function crossings(list: readonly Triangle[], faces: readonly Triangle[]): V[] {
  const out: V[] = [];
  const boxed = faces.map((f) => ({ f, low: [0, 1, 2].map((a) => Math.min(f[a]!, f[3 + a]!, f[6 + a]!)), high: [0, 1, 2].map((a) => Math.max(f[a]!, f[3 + a]!, f[6 + a]!)) }));
  const low = [0, 1, 2].map((a) => Math.min(...boxed.map((b) => b.low[a]!)));
  const high = [0, 1, 2].map((a) => Math.max(...boxed.map((b) => b.high[a]!)));
  for (const t of list) {
    for (let k = 0; k < 3; k++) {
      const [p, q] = [corner(t, k), corner(t, (k + 1) % 3)];
      if ([0, 1, 2].some((a) => Math.max(p[a]!, q[a]!) < low[a]! || Math.min(p[a]!, q[a]!) > high[a]!)) continue;
      const along = minus(q, p);
      for (const { f, low: from, high: to } of boxed) {
        if ([0, 1, 2].some((a) => Math.max(p[a]!, q[a]!) < from[a]! || Math.min(p[a]!, q[a]!) > to[a]!)) continue;
        const [e1, e2] = [minus(corner(f, 1), corner(f, 0)), minus(corner(f, 2), corner(f, 0))];
        const h = cross(along, e2);
        const det = dot(e1, h);
        if (Math.abs(det) < 1e-12) continue;
        const s = minus(p, corner(f, 0));
        const u = dot(s, h) / det;
        const r = cross(s, e1);
        const v = dot(along, r) / det;
        const w = dot(e2, r) / det;
        if (u < 0 || v < 0 || u + v > 1 || w < 0 || w > 1) continue;
        out.push([p[0] + along[0] * w, p[1] + along[1] * w, p[2] + along[2] * w]);
      }
    }
  }
  return out;
}
