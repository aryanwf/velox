import { readFileSync } from 'node:fs';
import { DoubleSide, MeshBasicMaterial, PerspectiveCamera, Raycaster, Vector3, type BufferGeometry, type Mesh } from 'three';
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

/** The place of 'mirror' in the zones of heroMaterial.ts. */
const MIRROR_ZONE = 24;

/** Points on the glass of one outside mirror, -1 left and 1 right, in the space of the car, and the body that may hide them. */
async function mirrorGlass(model: string, side: -1 | 1): Promise<{ glass: Vector3[]; body: Mesh<BufferGeometry> }> {
  const file = readFileSync(new URL(`../../src/vehicles/assets/${model}.glb`, import.meta.url));
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const { scene } = await loader.parseAsync(new Uint8Array(file).buffer, '');
  const body = scene.getObjectByName('body') as Mesh<BufferGeometry>;
  body.material = new MeshBasicMaterial({ side: DoubleSide });
  body.updateMatrixWorld();
  const { position, normal, uv1 } = body.geometry.attributes;
  const points: Vector3[] = [];
  for (let i = 0; i < position!.count; i++) {
    const at = new Vector3().fromBufferAttribute(position!, i);
    if (Math.floor(uv1!.getX(i) * 32 + 1e-3) !== MIRROR_ZONE || normal!.getZ(i) < 0.6) continue;
    // Other chrome is lower, further back or further forward.
    if (side * at.x > 0.8 && at.y > 0.8 && at.y < 1.1 && at.z > -0.85 && at.z < -0.2) points.push(at);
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

// The one on the far side is past the edge of the picture in every car. The hypercar's windscreen pillar leaves so little
// room beside it that one corner of the glass goes behind it, and that 16:10 cuts into it until the view widens with speed.
it.each(Object.keys(CABINS) as (keyof typeof CABINS)[])('shows the driver of the %s the mirror on their side, and the street in both', async (model) => {
  for (const side of [-1, 1] as const) {
    const { glass, body } = await mirrorGlass(model, side);
    expect(glass.length).toBeGreaterThan(0);
    // The shader looks for the glass this close to the place that the cabin names.
    for (const point of glass) expect(Math.abs(point.z - CABINS[model].outside[2])).toBeLessThan(0.06);
    if (side > 0) continue;
    for (const aspect of model === 'hyper' ? [16 / 9, 21 / 9] : [16 / 10, 16 / 9, 21 / 9]) {
      const { camera, car } = driver(model, aspect);
      let hidden = 0;
      for (const point of glass) {
        const seen = point.clone().add(car).project(camera);
        expect(Math.abs(seen.x), `${aspect.toFixed(2)} across`).toBeLessThan(1);
        expect(Math.abs(seen.y), `${aspect.toFixed(2)} up`).toBeLessThan(0.9);
        if (!clear(body, camera.position.clone().sub(car), point)) hidden++;
      }
      expect(hidden, 'corners behind the body').toBeLessThanOrEqual(model === 'hyper' ? 1 : 0);
    }
  }
});
