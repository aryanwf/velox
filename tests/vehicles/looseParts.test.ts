import { Box3, Matrix4, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { hang, LOOSE_PARTS, LOOSEST, shakeAt } from '../../src/vehicles/looseParts';

/** The lowest bumpers and the highest wing of the cars so far. */
const BOXES = {
  frontBumper: [new Box3(new Vector3(-0.92, 0.11, -2.37), new Vector3(0.92, 0.48, -1.5)), new Box3(new Vector3(-0.72, 0.2, -2.12), new Vector3(0.72, 0.96, -1.05))],
  rearBumper: [new Box3(new Vector3(-0.57, 0.09, 1.62), new Vector3(0.57, 0.53, 2.32)), new Box3(new Vector3(-0.96, 0.24, 1.74), new Vector3(0.96, 0.66, 2.44))],
  spoiler: [new Box3(new Vector3(-0.61, 0.86, 2.04), new Vector3(0.61, 0.93, 2.23)), new Box3(new Vector3(-0.81, 1.08, 1.24), new Vector3(0.81, 1.55, 1.73))],
};
const corners = ({ min, max }: Box3) => [min.x, max.x].flatMap((x) => [min.y, max.y].flatMap((y) => [min.z, max.z].map((z) => new Vector3(x, y, z))));

describe.each(LOOSE_PARTS)('a loose %s', (part) => {
  const matrix = new Matrix4();

  it('stays in its place until it is hit hard', () => {
    for (const box of BOXES[part]) expect(hang(part, box, 0.6, 0.65, 1, matrix)).toBe(false);
  });

  it('never touches the road, and never moves so far that its dents would vanish', () => {
    for (const box of BOXES[part]) {
      for (const [left, right] of [[1, 0], [0, 1], [1, 1], [0.8, 1]] as const) {
        for (const shake of [-1, 0, 1]) {
          expect(hang(part, box, left, right, shake, matrix)).toBe(true);
          for (const corner of corners(box)) {
            const at = corner.clone().applyMatrix4(matrix);
            expect(at.y).toBeGreaterThan(0.02);
            expect(at.distanceTo(corner)).toBeLessThan(LOOSEST);
          }
        }
      }
    }
  });

  it('gives way as a whole when both mounts are hurt', () => {
    const [box] = BOXES[part];
    hang(part, box!, 1, 1, 0, matrix);
    const heights = [box!.min.x, box!.max.x].map((x) => new Vector3(x, box!.min.y, box!.min.z).applyMatrix4(matrix).y - box!.min.y);
    for (const height of heights) expect(part === 'spoiler' ? height : -height).toBeGreaterThan(0.02);
  });

  it('comes off at the side that was hit', () => {
    const [box] = BOXES[part];
    hang(part, box!, 0, 1, 0, matrix);
    const moved = (x: number) => {
      const point = new Vector3(x, box!.min.y, (box!.min.z + box!.max.z) / 2);
      return point.clone().applyMatrix4(matrix).distanceTo(point);
    };
    expect(moved(box!.max.x)).toBeGreaterThan(2 * moved(box!.min.x));
  });
});

it('nothing rattles at a standstill', () => expect(shakeAt(0, 12.3, 1)).toBeCloseTo(0));
