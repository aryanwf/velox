import { Box3, BoxGeometry, Frustum, InstancedMesh, Matrix4, MeshBasicMaterial, PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { drawCarsInView, RoadView } from '../../src/core/inView';
import { Rng } from '../../src/core/rng';
import { RoadSpace } from '../../src/core/space';
import { loadTrack } from '../../src/core/tracks';

vi.mock('three/examples/jsm/loaders/GLTFLoader.js', async () => (await import('./carFiles')).loaderFromDisk());
vi.stubGlobal('matchMedia', () => ({ matches: false }));

describe('cars out of view', () => {
  it('reach no further than they are looked for', async () => {
    const { TRAFFIC_MODELS } = await import('../../src/vehicles/assets/traffic');
    const { CAR_MODELS } = await import('../../src/vehicles/carModels');
    const { TRAFFIC_REACH } = await import('../../src/vehicles/traffic');
    const { RIVAL_REACH } = await import('../../src/vehicles/rivals');
    const farthest = (box: Box3) => Math.hypot(Math.max(-box.min.x, box.max.x), Math.max(-box.min.y, box.max.y), Math.max(-box.min.z, box.max.z));

    for (const [name, { parts, scale }] of Object.entries(TRAFFIC_MODELS)) {
      for (const geometry of parts.values()) {
        geometry.computeBoundingBox();
        expect(farthest(geometry.boundingBox!) * scale, name).toBeLessThan(TRAFFIC_REACH);
      }
    }
    for (const [name, model] of Object.entries(CAR_MODELS)) {
      model.updateMatrixWorld(true);
      // Wheels are modelled at the origin and stand at the corners, which the body spans.
      expect(farthest(new Box3().setFromObject(model)) + 0.5, name).toBeLessThan(RIVAL_REACH);
    }
  }, 60_000);

  it('are left out only when nothing within their reach is in view', () => {
    const track = loadTrack('boulevard');
    const space = new RoadSpace(track);
    const view = new RoadView(space);
    const rng = new Rng(5);
    const mesh = new InstancedMesh(new BoxGeometry(), new MeshBasicMaterial(), 16);
    drawCarsInView(mesh, view, 3);
    const draw = (hook: unknown, ...rest: unknown[]) => (hook as (...args: unknown[]) => void).call(mesh, null, null, ...rest);
    const frustum = new Frustum();
    const projection = new Matrix4();
    const matrix = new Matrix4();
    const anchor = new Vector3();
    const point = new Vector3();
    let cut = 0;
    for (let round = 0; round < 400; round++) {
      const s = rng.range(0, track.length);
      space.recentre(s);
      space.follow(s);
      mesh.count = 16;
      for (let i = 0; i < 16; i++) mesh.setMatrixAt(i, matrix.makeTranslation(rng.range(-12, 12), 0.5, space.toZ(s + rng.range(-200, 400))));
      const camera = new PerspectiveCamera(rng.range(20, 100), 16 / 9, 0.3, 1500);
      camera.position.set(rng.range(-6, 6), rng.range(1, 8), space.toZ(s) + rng.range(-10, 10));
      camera.rotation.y = rng.range(-Math.PI, Math.PI);
      camera.updateMatrixWorld();
      frustum.setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      draw(mesh.onBeforeRender, camera);
      const drawn = mesh.count;
      draw(mesh.onAfterRender, camera);
      expect(mesh.count).toBe(16);
      for (let i = drawn; i < 16; i++, cut++) {
        mesh.getMatrixAt(i, matrix);
        space.place(anchor.setFromMatrixPosition(matrix));
        for (let k = 0; k < 100; k++) {
          point.set(rng.range(-1, 1), rng.range(-1, 1), rng.range(-1, 1)).setLength(2.99).add(anchor);
          expect(frustum.containsPoint(point)).toBe(false);
        }
      }
    }
    expect(cut).toBeGreaterThan(500);
  });
});
