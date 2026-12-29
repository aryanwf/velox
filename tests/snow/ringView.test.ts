import { CubeCamera, Matrix4, Mesh, MeshBasicMaterial, PerspectiveCamera, Vector3, WebGLCoordinateSystem, type WebGLCubeRenderTarget } from 'three';
import { describe, expect, it } from 'vitest';
import { Rng } from '../../src/core/rng';
import { withAllShown } from '../../src/render/allShown';
import { drawArcInView } from '../../src/world/snow/ringView';
import { mountainRing } from '../../src/world/snow/sky';

const COLUMNS = 960;
const BANDS = 35;
const geometry = mountainRing(new Rng(1).fork('mountains'));
const index = geometry.index!.array;
const position = geometry.getAttribute('position');
const triangles = COLUMNS * BANDS * 2;
const mesh = new Mesh(geometry, new MeshBasicMaterial());
const heading = { value: 0 };
drawArcInView(mesh, heading, 0.1);

const draw = (camera: PerspectiveCamera): { start: number; count: number } => {
  camera.updateMatrixWorld(true);
  (mesh.onBeforeRender as (...of: unknown[]) => void)(null, null, camera);
  const { start, count } = geometry.drawRange;
  (mesh.onAfterRender as (...of: unknown[]) => void)();
  return { start: start / 3, count: count / 3 };
};

/** How many of the triangles that a camera is not given have a part in view. Sharp: each must be wholly beyond one side. */
function missed(camera: PerspectiveCamera, start: number, count: number): number {
  // As the vertex shader does it: turned with the heading, lowered, and only the way the camera looks.
  const clip = new Matrix4()
    .copy(camera.matrixWorldInverse)
    .setPosition(0, 0, 0)
    .premultiply(camera.projectionMatrix)
    .multiply(new Matrix4().makeTranslation(0, -0.1, 0))
    .multiply(new Matrix4().makeRotationY(heading.value));
  const e = clip.elements;
  const outside = new Uint8Array(position.count);
  const p = new Vector3();
  for (let i = 0; i < position.count; i++) {
    p.fromBufferAttribute(position, i);
    const x = e[0]! * p.x + e[4]! * p.y + e[8]! * p.z + e[12]!;
    const y = e[1]! * p.x + e[5]! * p.y + e[9]! * p.z + e[13]!;
    const w = e[3]! * p.x + e[7]! * p.y + e[11]! * p.z + e[15]!;
    outside[i] = (x < -w ? 1 : 0) | (x > w ? 2 : 0) | (y < -w ? 4 : 0) | (y > w ? 8 : 0) | (w <= 0 ? 16 : 0);
  }
  let found = 0;
  for (let t = 0; t < triangles; t++) {
    if ((t - start + triangles) % triangles < count) continue;
    if ((outside[index[t * 3]!]! & outside[index[t * 3 + 1]!]! & outside[index[t * 3 + 2]!]!) === 0) found++;
  }
  return found;
}

function faces(): PerspectiveCamera[] {
  const rig = new CubeCamera(0.4, 160, { width: 256 } as unknown as WebGLCubeRenderTarget);
  rig.coordinateSystem = WebGLCoordinateSystem;
  rig.updateCoordinateSystem();
  rig.position.set(3, 1.1, -40);
  rig.updateMatrixWorld(true);
  return rig.children as PerspectiveCamera[];
}

describe('the mountain ring', () => {
  it('is held twice, slice by slice, each in the order of the whole ring', () => {
    expect(index.length).toBe(triangles * 6);
    expect([...index.subarray(triangles * 3)]).toEqual([...index.subarray(0, triangles * 3)]);
    const WIDE = COLUMNS / 60;
    let wrong = 0;
    let at = 0;
    for (let slice = 0; slice < 60; slice++) {
      for (let j = BANDS - 1; j >= 0; j--) {
        for (let i = slice * WIDE; i < (slice + 1) * WIDE; i++) {
          const near = j * COLUMNS;
          const far = near + COLUMNS;
          const next = (i + 1) % COLUMNS;
          for (const vertex of [near + i, near + next, far + i, near + next, far + next, far + i]) {
            if (index[at++] !== vertex) wrong++;
          }
        }
      }
    }
    expect(wrong).toBe(0);
  });

  it('leaves out nothing that any camera could see', () => {
    const rng = new Rng(7);
    const cameras = faces();
    for (let n = 0; n < 150; n++) {
      const camera = new PerspectiveCamera(rng.range(15, 140), rng.range(0.4, 3.5), 0.1, 4000);
      camera.position.set(rng.range(-20, 20), rng.range(-2, 30), rng.range(-50, 50));
      camera.rotation.set(rng.range(-1.6, 1.6) * (n % 3 === 0 ? 1 : 0.25), rng.range(-Math.PI, Math.PI), n % 2 === 0 ? 0 : rng.range(-0.8, 0.8), 'YXZ');
      // A mirror shows its picture the other way round, or looks from below the road.
      if (n % 5 === 0) camera.projectionMatrix.premultiply(new Matrix4().makeScale(-1, 1, 1));
      if (n % 7 === 0) camera.scale.y = -1;
      cameras.push(camera);
    }
    cameras.forEach((camera, n) => {
      heading.value = n < 6 ? 0.4 : rng.range(-9, 9);
      const { start, count } = draw(camera);
      expect(start + count).toBeLessThanOrEqual(triangles * 2);
      expect(count).toBeLessThanOrEqual(triangles);
      expect(missed(camera, start, count), `camera ${n}`).toBe(0);
    });
  }, 60_000);

  it('draws a part of the ring ahead, and none of it straight up or down', () => {
    heading.value = 2;
    const chase = new PerspectiveCamera(65, 16 / 9, 0.1, 4000);
    expect(draw(chase).count).toBeLessThan(triangles * 0.4);
    const [east, west, up, down, south, north] = faces().map((camera) => draw(camera).count);
    for (const side of [east!, west!, south!, north!]) expect(side).toBeLessThan(triangles * 0.3);
    expect(up).toBe(0);
    expect(down).toBe(0);
  });

  it('is all there again afterwards, and while everything is prepared', () => {
    const camera = new PerspectiveCamera(65, 16 / 9);
    heading.value = 2;
    draw(camera);
    expect(geometry.drawRange).toEqual({ start: 0, count: triangles * 3 });
    let during: ReturnType<typeof draw> | undefined;
    withAllShown(mesh, () => (during = draw(camera)));
    expect(during).toEqual({ start: 0, count: triangles });
    expect(draw(camera).count).toBeLessThan(triangles);
  });
});
