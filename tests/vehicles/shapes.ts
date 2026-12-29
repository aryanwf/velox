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
