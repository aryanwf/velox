import { Box3, BoxGeometry, Frustum, InstancedMesh, Matrix4, MeshBasicMaterial, PerspectiveCamera, Scene, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { drawCarsInView, RoadView } from '../../src/core/inView';
import { allCars } from './carFiles';
import { Rng } from '../../src/core/rng';
import { RoadSpace } from '../../src/core/space';
import { loadTrack } from '../../src/core/tracks';
import type { FrameInfo, GameContext, OncomingVehicle, ParkedVehicle } from '../../src/core/types';

vi.mock('three/examples/jsm/loaders/GLTFLoader.js', async () => (await import('./carFiles')).loaderFromDisk());
vi.stubGlobal('matchMedia', () => ({ matches: false }));
/** A canvas that takes every drawing call and draws nothing. */
const context: unknown = new Proxy(function () {}, { get: (_, key) => (key === Symbol.toPrimitive ? () => 0 : context), apply: () => context, set: () => true });
vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => context }) });

describe('cars out of view', () => {
  it('reach no further than they are looked for, the opponents', async () => {
    const { CAR_MODELS } = await import('../../src/vehicles/carModels');
    await allCars();
    const { RIVAL_REACH } = await import('../../src/vehicles/rivals');
    for (const [name, model] of Object.entries(CAR_MODELS)) {
      model.updateMatrixWorld(true);
      const { min, max } = new Box3().setFromObject(model);
      const farthest = Math.hypot(Math.max(-min.x, max.x), Math.max(-min.y, max.y), Math.max(-min.z, max.z));
      // Wheels are modelled at the origin and stand at the corners, which the body spans.
      expect(farthest + 0.5, name).toBeLessThan(RIVAL_REACH);
    }
  }, 60_000);

  it('reach no further than they are looked for, every kind of traffic with all that it carries or tows', async () => {
    const { createTraffic, TRAFFIC_REACH } = await import('../../src/vehicles/traffic');
    const { TRAFFIC_SPECS } = await import('../../src/core/vehicleSpecs');
    const track = loadTrack('varnmoor');
    const space = new RoadSpace(track);
    space.follow(1000);
    const scene = new Scene();
    const ctx = { scene, space, track, preferences: { reducedMotion: 'off' }, surfaces: { standard: () => new MeshBasicMaterial() } };
    const traffic = await createTraffic(ctx as unknown as GameContext, 64);
    const meshes = scene.children as InstancedMesh[];

    const drawn = new Set<InstancedMesh>();
    const matrix = new Matrix4();
    const anchor = new Vector3();
    const point = new Vector3();
    let farthest = 0;
    // Near, in the middle distance and far: each is another shape. The variants pick among the cars on a tow truck.
    for (const [ahead, variant] of [[5, 0.01], [40, 0.53], [200, 0.99]] as const) {
      const parked: ParkedVehicle[] = TRAFFIC_SPECS.map((_, type) => ({ s: 1000 + ahead, x: 8, y: 0, yaw: 0.4, type, variant, hazard: true }));
      const oncoming: OncomingVehicle[] = TRAFFIC_SPECS.map((_, type) => ({ s: 1000 - ahead, x: -12, yaw: Math.PI, type, variant }));
      const cars = TRAFFIC_SPECS.map((_, type) => ({
        id: type, type, variant, s: 1000 + ahead, x: 3, yaw: 0.3, prevS: 1000 + ahead, prevX: 3, prevYaw: 0.3,
        pitch: 0.05, roll: 0.08, bob: 0.08, brake: 1, speed: 20, damage: 1, wrecked: type % 2 === 0, indicator: 1, hinge: 0.7, lane: 0,
      }));
      traffic({ time: 2, alpha: 1, sim: { player: { s: 1000, prevS: 1000, x: 0, prevX: 0, yaw: 0, prevYaw: 0 }, traffic: cars, rivals: [{ ...cars[0], kind: 'police', siren: 1, config: { wear: 0 }, wheels: Array.from({ length: 4 }, () => ({ travel: 0, spin: 0, steer: 0 })) }] } } as unknown as FrameInfo, parked, oncoming);
      for (const mesh of meshes) {
        const { position, iHub: hub, iTurn: turn } = mesh.geometry.attributes;
        for (let i = 0; i < mesh.count; i++) {
          drawn.add(mesh);
          mesh.getMatrixAt(i, matrix);
          anchor.setFromMatrixPosition(matrix);
          for (let v = 0; v < position!.count; v++) {
            point.fromBufferAttribute(position!, v);
            // A turning wheel: see CAR_WHEEL in trafficMaterial.ts. However it is turned, it stays this far from its hub.
            const far = hub
              ? Math.hypot(hub.getX(i), hub.getY(i), hub.getZ(i)) + Math.hypot(point.x * hub.getW(i), point.y * turn!.getZ(i), point.z * turn!.getZ(i))
              : point.applyMatrix4(matrix).distanceTo(anchor);
            farthest = Math.max(farthest, far);
          }
        }
      }
    }
    expect(meshes.filter((mesh) => !drawn.has(mesh)).map((mesh) => mesh.name)).toEqual([]);
    // The trailer is the longest. A slope or a leaning road stretches a long thing a little, and dents move its skin.
    expect(farthest).toBeGreaterThan(8);
    expect(farthest).toBeLessThan(TRAFFIC_REACH - 1.5);
  }, 120_000);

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
