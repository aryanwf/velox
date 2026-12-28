/**
 * The player's car as it is drawn from behind while driving. Its shapes hold detail far finer than a pixel from there, so
 * each gets a second, lighter list of triangles into the same points, kept behind the model's in the one index. See
 * userData.light of a geometry: start and count of the light list, then of the light list split for dents.
 */
import { BufferAttribute, type BufferGeometry } from 'three';
import { MeshoptSimplifier } from 'three/examples/jsm/libs/meshopt_simplifier.module.js';

await MeshoptSimplifier.ready;

/** Metres that the lighter shape may leave the model's by: a third of a pixel from the chase camera at 1080p. */
const ERROR = 0.0015;
/** What counts beside the shape: the normal, the zone of paint, and the baked dirt, shade and wear. */
const WEIGHTS = [0.2, 0.2, 0.2, 1, 0.5, 0.5, 0.5];
/** Metres: the size of the cells that lettering() marks. */
const CELL = 0.02;

/**
 * Tells which points of a shape lie right under lettering, which has to keep its surface: 1 for each to leave alone. The
 * shapes and the lettering must be given in the same space.
 */
export function underLettering(lettering: readonly BufferGeometry[]): (geometry: BufferGeometry) => Uint8Array {
  const cells = new Set<string>();
  for (const sheet of lettering) {
    const at = sheet.getAttribute('position');
    const index = sheet.index!;
    for (let i = 0; i < index.count; i += 3) {
      const corners = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
      const [x, y, z] = [0, 1, 2].map((axis) => {
        const values = corners.map((corner) => at.getComponent(corner, axis));
        return [Math.floor(Math.min(...values) / CELL), Math.floor(Math.max(...values) / CELL)] as const;
      }) as [readonly [number, number], readonly [number, number], readonly [number, number]];
      for (let a = x[0]; a <= x[1]; a++) for (let b = y[0]; b <= y[1]; b++) for (let c = z[0]; c <= z[1]; c++) cells.add(`${a} ${b} ${c}`);
    }
  }
  return (geometry) => {
    const at = geometry.getAttribute('position');
    return Uint8Array.from({ length: at.count }, (_, i) =>
      cells.has(`${Math.floor(at.getX(i) / CELL)} ${Math.floor(at.getY(i) / CELL)} ${Math.floor(at.getZ(i) / CELL)}`) ? 1 : 0);
  };
}

/**
 * Puts the light list behind the model's triangles. Once per shape, and before it is split for dents. The points and what
 * they carry stay as they are, and the shape still draws the model's triangles.
 */
export function addLight(geometry: BufferGeometry, lock: Uint8Array | null = null): void {
  const { index, userData } = geometry;
  if (!index || userData['light'] || userData['dents']) return;
  const { position, normal, uv1, uv2 } = geometry.attributes;
  if (!position || !normal || !uv1 || !uv2) return;
  const points = new Float32Array(position.count * 3);
  const carried = new Float32Array(position.count * 7);
  for (let i = 0; i < position.count; i++) {
    points.set([position.getX(i), position.getY(i), position.getZ(i)], i * 3);
    carried.set([normal.getX(i), normal.getY(i), normal.getZ(i), uv1.getX(i) * 32, uv1.getY(i), uv2.getX(i), uv2.getY(i)], i * 7);
  }
  const [light] = MeshoptSimplifier.simplifyWithAttributes(new Uint32Array(index.array), points, 3, carried, 7, WEIGHTS, lock, 0, ERROR, ['ErrorAbsolute']);
  const count = index.count;
  const both = position.count > 0xffff ? new Uint32Array(count + light.length) : new Uint16Array(count + light.length);
  both.set(index.array);
  both.set(light, count);
  // It may have been drawn already. What is on the graphics card is freed, and sent again with the next frame.
  geometry.dispose();
  geometry.setIndex(new BufferAttribute(both, 1));
  geometry.setDrawRange(0, count);
  // A new object: clone() hands the old one on to copies, whose index has no light list.
  geometry.userData = { ...userData, light: [count, light.length, count, light.length] };
}
