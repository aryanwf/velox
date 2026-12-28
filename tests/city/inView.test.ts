import {
  Box3,
  Frustum,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  OrthographicCamera,
  PerspectiveCamera,
  Scene,
  Vector2,
  Vector3,
  type Camera,
} from 'three';
import { describe, expect, it, vi } from 'vitest';
import { CHUNK_LENGTH } from '../../src/core/config';
import { LightRegistry } from '../../src/core/lights';
import { Rng } from '../../src/core/rng';
import { RoadSpace } from '../../src/core/space';
import { loadTrack, TRACKS } from '../../src/core/tracks';
import type { FrameInfo, GameContext, Placement } from '../../src/core/types';
import { withAllShown } from '../../src/render/allShown';

// Pictures and the ground take no part in what is looked at here.
vi.mock('../../src/world/surfaceTextures', async (actual) => ({ ...(await actual<typeof import('../../src/world/surfaceTextures')>()), loadSurfaceTextures: async () => ({}) }));
vi.mock('../../src/world/ground', () => ({ createGround: () => () => {} }));

/** A canvas that takes every drawing call and draws nothing. */
const context: unknown = new Proxy(function () {}, { get: (_, key) => (key === Symbol.toPrimitive ? () => 0 : context), apply: () => context, set: () => true });
vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => context }) });

/** As render/surfaces.ts: every material tells how the road places what wears it. */
const material = (placement: Placement = 'road') => Object.assign(new MeshBasicMaterial(), { userData: { placement } });

async function city(id: string) {
  const { createWorld } = await import('../../src/world');
  const track = loadTrack(id);
  const space = new RoadSpace(track);
  const scene = new Scene();
  const world = createWorld({
    scene,
    space,
    track,
    rng: new Rng(1),
    lights: new LightRegistry(),
    quality: { name: 'high', drawDistance: 700, propDensity: 1 },
    uniforms: { uShelter: { value: new Vector2() } },
    stageMaterials: { bind: () => {} },
    surfaces: {
      standard: (_: unknown, __: unknown, ___: unknown, placement?: Placement) => material(placement),
      plain: (_: unknown, __: unknown, placement?: Placement) => material(placement),
    },
  } as unknown as GameContext);
  const drive = (s: number) => {
    space.recentre(s);
    space.follow(s);
    world.update({ sim: { player: { s } }, dt: 0 } as unknown as FrameInfo);
  };
  return { track, space, scene, drive };
}

/** Cameras of every kind the game has, around a player at this z, and some more. */
function cameras(z: number, rng: Rng): Camera[] {
  const out: Camera[] = [];
  const at = (camera: Camera, x: number, y: number, dz: number, tx: number, ty: number, tz: number) => {
    camera.position.set(x, y, z + dz);
    camera.lookAt(tx, ty, z + tz);
    camera.updateMatrixWorld();
    out.push(camera);
  };
  const view = (fov = 65, aspect = 16 / 9, far = 1500) => new PerspectiveCamera(fov, aspect, 0.3, far);
  at(view(), 0, 2.2, 6, 0, 1, -10);
  at(view(75), 0, 3.5, 11, 0, 1, -10);
  at(view(70), 0, 1.1, -1, 0, 1, -20);
  // The mirror, then out of the side windows, from above and from beside the road.
  at(view(30, 4), 0, 1.3, 0, 0, 1.2, 20);
  at(view(50), -2, 1.4, 0, -20, 1.4, -2);
  at(view(50), 2, 1.4, 0, 20, 1.4, 2);
  at(view(50), 0, 40, 10, 0, 0, -40);
  at(view(35), -12, 3, -25, 0, 1, 0);
  for (let i = 0; i < 4; i++) {
    at(view(rng.range(20, 90)), rng.range(-9, 9), rng.range(0.4, 12), rng.range(-30, 30), rng.range(-60, 60), rng.range(-5, 20), rng.range(-200, 200));
  }
  // The faces of the street cube.
  for (const [x, y, dz] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0.01], [0, -1, 0.01], [0, 0, 1], [0, 0, -1]] as const) {
    at(view(90, 1, 160), 0, 1, 0, x, 1 + y, dz);
  }
  // The boxes of two shadow cascades.
  for (const radius of [25, 90]) {
    at(new OrthographicCamera(-radius, radius, radius, -radius, 1, 300), 40, 110, 30, 0, 0, -radius * 0.7);
  }
  return out;
}

/** Points on the surface of the box around one instance, where the shader draws them. */
function drawnPoints(space: RoadSpace, mesh: InstancedMesh, i: number, box: Box3, out: Vector3[]): number {
  const matrix = new Matrix4();
  mesh.getMatrixAt(i, matrix);
  const road = (mesh.material as MeshBasicMaterial).userData['placement'] === 'road';
  const anchor = new Vector3().setFromMatrixPosition(matrix);
  anchor.z += mesh.position.z;
  const placed = anchor.clone();
  const heading = road ? 0 : space.place(placed);
  let n = 0;
  // Along z as finely as long pieces are cut.
  for (let k = 0; k <= 8; k++) {
    for (const x of [box.min.x, box.max.x]) {
      for (const y of [box.min.y, box.max.y]) {
        const point = (out[n++] ??= new Vector3()).set(x, y, box.min.z + ((box.max.z - box.min.z) * k) / 8).applyMatrix4(matrix);
        point.z += mesh.position.z;
        if (road) space.place(point);
        else {
          const dx = point.x - anchor.x;
          const dz = point.z - anchor.z;
          point.set(placed.x + dx * Math.cos(heading) - dz * Math.sin(heading), point.y + placed.y - anchor.y, placed.z + dx * Math.sin(heading) + dz * Math.cos(heading));
        }
      }
    }
  }
  return n;
}

/** Calls the hooks as the renderer does and returns how many instances the camera gets. */
function drawn(mesh: InstancedMesh, camera: Camera): number {
  const draw = (hook: unknown, ...rest: unknown[]) => (hook as (...args: unknown[]) => void).call(mesh, null, ...rest);
  const shadow = camera instanceof OrthographicCamera;
  if (shadow) draw(mesh.onBeforeShadow, mesh, null, camera);
  else draw(mesh.onBeforeRender, null, camera);
  const count = mesh.count;
  if (shadow) draw(mesh.onAfterShadow, mesh, null, camera);
  else draw(mesh.onAfterRender, null, camera);
  return count;
}

const CITY = Object.values(TRACKS)
  .filter((track) => track.map === 'city')
  .map((track) => track.id);

describe('what each camera gets of the city', () => {
  it.each(CITY)('never leaves out anything that it can see, on %s', async (id) => {
    const { track, space, scene, drive } = await city(id);
    const pools = scene.children.filter((o): o is InstancedMesh => o instanceof InstancedMesh);
    expect(pools.length).toBeGreaterThan(60);
    const rng = new Rng(7);
    const frustum = new Frustum();
    const projection = new Matrix4();
    const points: Vector3[] = [];
    // All round the lap, and where it bends most.
    const places = Array.from({ length: 24 }, (_, i) => (track.length * i) / 24 + rng.range(0, CHUNK_LENGTH));
    let tightest = 0;
    for (let s = 0; s < track.length; s += 8) if (Math.abs(track.curvature(s)) > Math.abs(track.curvature(tightest))) tightest = s;
    places.push(tightest - 40, tightest - 10, tightest + 15);

    let sent = 0;
    let all = 0;
    for (const s of places) {
      drive(s);
      const views = cameras(space.toZ(s), rng);
      const counts = views.map((camera) => pools.map((mesh) => (mesh.visible ? drawn(mesh, camera) : 0)));
      for (const [p, mesh] of pools.entries()) {
        if (!mesh.visible) continue;
        const total = mesh.count;
        mesh.geometry.computeBoundingBox();
        const least = Math.min(...counts.map((of) => of[p]!));
        sent += counts.reduce((sum, of) => sum + of[p]!, 0);
        all += total * views.length;
        for (let i = least; i < total; i++) {
          const n = drawnPoints(space, mesh, i, mesh.geometry.boundingBox!, points);
          // Its distance from the chunk behind the player, as the pool was filled.
          const chunk = Math.floor(-mesh.instanceMatrix.array[i * 16 + 14]! / CHUNK_LENGTH);
          for (const [v, camera] of views.entries()) {
            if (i < counts[v]![p]!) continue;
            // The street cube only ever got what is close to the car.
            if (camera instanceof PerspectiveCamera && camera.far <= 200 && chunk >= 5) continue;
            frustum.setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
            for (let k = 0; k < n; k++) {
              if (frustum.containsPoint(points[k]!)) expect.fail(`s ${s.toFixed(1)}, camera ${v}: ${mesh.name || mesh.layers.mask} instance ${i} of ${total} is in view and left out`);
            }
          }
        }
        expect(mesh.count).toBe(total);
      }
    }
    // It has to be worth something too.
    expect(sent).toBeLessThan(all * 0.8);
  }, 300_000);

  it('gets everything while all of it is sent to the graphics card', async () => {
    const { scene, drive } = await city('boulevard');
    drive(100);
    const camera = new PerspectiveCamera(30, 1, 0.3, 1500);
    camera.position.y = 500;
    camera.lookAt(0, 1000, 0);
    camera.updateMatrixWorld();
    const pools = scene.children.filter((o): o is InstancedMesh => o instanceof InstancedMesh && o.visible);
    const some = pools.filter((mesh) => mesh.count > 0 && drawn(mesh, camera) === 0);
    expect(some.length).toBeGreaterThan(30);
    withAllShown(scene, () => {
      for (const mesh of pools) expect(drawn(mesh, camera)).toBe(mesh.count);
    });
    for (const mesh of some) expect(drawn(mesh, camera)).toBe(0);
  });
});
