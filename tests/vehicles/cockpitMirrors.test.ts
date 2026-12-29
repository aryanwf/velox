import { readFileSync } from 'node:fs';
import { DoubleSide, MeshBasicMaterial, PerspectiveCamera, Raycaster, Vector3, type BufferGeometry, type Group, type Mesh } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { expect, it, vi } from 'vitest';
import { EventBus } from '../../src/core/events';
import { RoadSpace } from '../../src/core/space';
import { loadTrack } from '../../src/core/tracks';
import type { FrameInfo, GameContext } from '../../src/core/types';
import { updateCamera } from '../../src/game/chaseCamera';
import { Simulation } from '../../src/game/simulation';
import { TrackSurface } from '../../src/game/surface';
import { CABINS } from '../../src/vehicles/cockpit';
import { moveInsideMirror, MOVES } from '../../src/vehicles/insideMirror';

/** The place of 'mirror' in the zones of heroMaterial.ts. */
const MIRROR_ZONE = 24;

/** The model of a car as it is in its file. */
async function load(model: string): Promise<Group> {
  const file = readFileSync(new URL(`../../src/vehicles/assets/${model}.glb`, import.meta.url));
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  return (await loader.parseAsync(new Uint8Array(file).buffer, '')).scene;
}

/** Points on the glass of one mirror, -1 left, 0 inside and 1 right, in the space of the car, and the body that may hide them. */
async function mirrorGlass(model: string, side: -1 | 0 | 1): Promise<{ glass: Vector3[]; body: Mesh<BufferGeometry> }> {
  const scene = await load(model);
  // As the game does after loading.
  if (model in MOVES) moveInsideMirror(scene, MOVES[model as keyof typeof MOVES]);
  const body = scene.getObjectByName('body') as Mesh<BufferGeometry>;
  body.material = new MeshBasicMaterial({ side: DoubleSide });
  body.updateMatrixWorld();
  const { position, normal, uv1 } = body.geometry.attributes;
  const points: Vector3[] = [];
  for (let i = 0; i < position!.count; i++) {
    const at = new Vector3().fromBufferAttribute(position!, i);
    if (Math.floor(uv1!.getX(i) * 32 + 1e-3) !== MIRROR_ZONE || normal!.getZ(i) < 0.6) continue;
    // Other chrome is lower, further back or further forward.
    const here = side === 0 ? Math.abs(at.x) < 0.2 && at.y > (model === 'muscle' ? 1.06 : 0.9) && at.y < 1.3 : side * at.x > 0.75 && at.y > 0.7 && at.y < 1.1;
    if (here && at.z > -0.85 && at.z < 0.2) points.push(at);
  }
  return { glass: points, body };
}

/** The camera of a standing car's driver. */
function driver(model: keyof typeof CABINS, aspect: number) {
  const track = loadTrack('boulevard');
  const sim = new Simulation(1, new EventBus(), new TrackSurface(track, () => 0));
  sim.reset(1, { s: 100, x: 0, speed: 0, traffic: 0 });
  const camera = new PerspectiveCamera(60, aspect, 0.1, 1000);
  const space = new RoadSpace(track);
  space.follow(100);
  updateCamera({ camera, space, track } as unknown as GameContext, { time: 0, dt: 0, alpha: 1, sim } as FrameInfo, sim.camera, { shake: 1, fov: 1 }, { view: 'cockpit', model, yaw: 0, lift: 0, back: false });
  camera.updateMatrixWorld();
  return { camera, car: new Vector3(sim.player.x, 0, space.toZ(100)) };
}

/** Whether nothing of the body stands between the eye and the point, both in the space of the car. */
function clear(body: Mesh, eye: Vector3, point: Vector3): boolean {
  const way = point.clone().sub(eye);
  return new Raycaster(eye, way.clone().normalize(), 0, way.length() - 0.02).intersectObject(body).length === 0;
}

// The loader expects a browser.
vi.stubGlobal('self', globalThis);

// The one on the far side is past the edge of the picture in every car.
it.each(Object.keys(CABINS) as (keyof typeof CABINS)[])('shows the driver of the %s the mirror on their side, and the street in both', async (model) => {
  for (const side of [-1, 1] as const) {
    const { glass, body } = await mirrorGlass(model, side);
    expect(glass.length).toBeGreaterThan(0);
    // The shader looks for the glass this close to the place that the cabin names.
    for (const point of glass) expect(Math.abs(point.z - CABINS[model].outside[2])).toBeLessThan(0.06);
    if (side > 0) continue;
    for (const aspect of [16 / 10, 16 / 9, 21 / 9]) {
      const { camera, car } = driver(model, aspect);
      for (const point of glass) {
        const seen = point.clone().add(car).project(camera);
        expect(Math.abs(seen.x), `${aspect.toFixed(2)} across`).toBeLessThan(1);
        expect(Math.abs(seen.y), `${aspect.toFixed(2)} up`).toBeLessThan(0.9);
        expect(clear(body, camera.position.clone().sub(car), point), 'hidden by the body').toBe(true);
      }
    }
  }
});

// In these four it was almost beside the driver, partly or mostly out of the picture.
it.each(['hyper', 'muscle', 'rally', 'gt'] as const)('shows the driver of the %s the whole mirror inside, beside the road and level with their eyes', async (model) => {
  const { glass, body } = await mirrorGlass(model, 0);
  expect(glass.length).toBeGreaterThan(0);
  const [x, y, z] = CABINS[model].inside;
  for (const point of glass) expect(point.distanceTo(new Vector3(x, y, z))).toBeLessThan(0.11);
  for (const aspect of [16 / 10, 16 / 9, 21 / 9]) {
    const { camera, car } = driver(model, aspect);
    const eye = camera.position.clone().sub(car);
    for (const point of glass) {
      const seen = point.clone().add(car).project(camera);
      expect(seen.x, `${aspect.toFixed(2)} across`).toBeLessThan(1);
      expect(seen.x, `${aspect.toFixed(2)} off the road`).toBeGreaterThan(0.3);
      expect(point.y - eye.y, 'no further under the eyes').toBeGreaterThan(-0.02);
      expect(clear(body, eye, point), 'hidden by the body').toBe(true);
    }
  }
});

it.each(['muscle', 'rally', 'gt'] as const)('moves the mirror of the %s, its back and its stem, and nothing else', async (model) => {
  const before = await load(model);
  const after = await load(model);
  moveInsideMirror(after, MOVES[model]);
  for (const name of ['body', 'mid_body', 'far_body']) {
    const [was, is] = [before, after].map((scene) => (scene.getObjectByName(name) as Mesh).geometry.getAttribute('position'));
    let moved = 0;
    for (let i = 0; i < was!.count; i++) if (new Vector3().fromBufferAttribute(was!, i).distanceTo(new Vector3().fromBufferAttribute(is!, i)) > 1e-6) moved++;
    // Stem, back and glass as tools/blender/road.py makes them; the lighter copy for the road's mirror has fewer points.
    if (name === 'body') expect(moved).toBe(36 + 96 + 24);
    else expect(moved, name).toBeGreaterThan(20);
    expect(moved, name).toBeLessThanOrEqual(36 + 96 + 24);
  }
});
