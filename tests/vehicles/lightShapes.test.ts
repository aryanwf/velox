import { BufferAttribute, BufferGeometry, Matrix4, Mesh, MeshBasicMaterial, PerspectiveCamera, Vector3, type Object3D } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { LAYER } from '../../src/core/stages';
import { defaultVehicleConfig, parseVehicleConfig } from '../../src/core/vehicleConfig';
import { eyeOf } from '../../src/game/chaseCamera';
import { allCars } from './carFiles';

vi.mock('three/examples/jsm/loaders/GLTFLoader.js', async () => (await import('./carFiles')).loaderFromDisk());

const { BUILT_MODELS, fitCar } = await import('../../src/vehicles/carModels');
await allCars();
const { LONGEST_EDGE, readyForDents, refine } = await import('../../src/vehicles/damage');
const { joined } = await import('../../src/vehicles/mergedParts');
const { drawByView } = await import('../../src/vehicles/drivingView');

const INTACT = [0, 0, 0, 0, 0, 0];
const TOUCHED = [0, 0.0001, 0, 0, 0, 0];
const WRECKED = [1, 1, 1, 1, 1, 1];
const materials = { body: new MeshBasicMaterial(), decals: new MeshBasicMaterial(), glass: new MeshBasicMaterial() };

/** The meshes of the full car that are on screen. */
function shown(car: Object3D): Mesh[] {
  const out: Mesh[] = [];
  const walk = (node: Object3D) => {
    if (!node.visible) return;
    if (node instanceof Mesh && node.layers.mask === 1 << LAYER.DETAIL_NO_REFLECT) out.push(node);
    node.children.forEach(walk);
  };
  walk(car);
  return out;
}

/** What a mesh draws for a camera, as [first index, triangles], and that it is as before afterwards. */
function draw(mesh: Mesh, camera: PerspectiveCamera): [start: number, triangles: number] {
  const { geometry } = mesh;
  const was = { ...geometry.drawRange };
  mesh.onBeforeRender(null as never, null as never, camera, geometry, mesh.material as MeshBasicMaterial, null as never);
  const { start, count } = geometry.drawRange;
  const out: [number, number] = [start, Math.max(0, Math.min(count, geometry.index!.count - start)) / 3];
  mesh.onAfterRender(null as never, null as never, camera, geometry, mesh.material as MeshBasicMaterial, null as never);
  expect(geometry.drawRange).toEqual(was);
  return out;
}

const camera = (at: readonly number[], yaw = 0) => {
  const out = new PerspectiveCamera(62, 16 / 9, 0.06, 1000);
  out.position.set(at[0]!, at[1]!, at[2]!);
  out.rotation.y = yaw;
  out.updateMatrixWorld();
  return out;
};

/** Whether a corner of a triangle that the mesh can draw lies in the view. */
function anyInView(mesh: Mesh, view: PerspectiveCamera): boolean {
  const { geometry } = mesh;
  const position = geometry.getAttribute('position');
  const at = new Vector3();
  const { start, count } = geometry.drawRange;
  for (let i = start; i < Math.min(geometry.index!.count, start + count); i++) {
    at.fromBufferAttribute(position, geometry.index!.getX(i)).applyMatrix4(mesh.matrixWorld).project(view);
    if (Math.abs(at.x) <= 1 && Math.abs(at.y) <= 1 && Math.abs(at.z) <= 1) return true;
  }
  return false;
}

/** Everything that would have to go to the graphics card if it were new. */
const held = (root: Object3D): unknown[] => {
  const out: unknown[] = [];
  root.traverse((node) => {
    const geometry = (node as Mesh<BufferGeometry>).geometry;
    if (geometry) out.push(geometry, geometry.index, geometry.index?.version, ...Object.values(geometry.attributes));
  });
  return out;
};

/** A square of `side` metres with the model's two triangles and, as its light list, one of them. */
function square(side: number, x: number, lit = true): BufferGeometry {
  const out = new BufferGeometry();
  out.setAttribute('position', new BufferAttribute(new Float32Array([x, 0, 0, x + side, 0, 0, x + side, side, 0, x, side, 0]), 3));
  out.setIndex(new BufferAttribute(new Uint16Array(lit ? [0, 1, 2, 0, 2, 3, 0, 1, 2] : [0, 1, 2, 0, 2, 3]), 1));
  if (lit) {
    out.userData['light'] = [6, 3, 6, 3];
    out.setDrawRange(0, 6);
  }
  return out;
}

/** The x of every corner that a range of the index names. */
const corners = ({ index, attributes }: BufferGeometry, start: number, count: number): number[] =>
  Array.from({ length: count }, (_, i) => attributes['position']!.getX(index!.getX(start + i)));

describe('a light list behind the model\'s triangles', () => {
  it('is split for dents along with them, over the same new points', () => {
    const geometry = square(1, 0);
    expect(refine(geometry, 1)).toBeGreaterThan(0);
    const [, model, splitAt, split] = geometry.userData['dents'] as number[];
    const [lightAt, light, lightSplitAt, lightSplit] = geometry.userData['light'] as number[];
    expect([model, splitAt, lightAt, light]).toEqual([6, 6, 6 + split!, 3]);
    expect(lightSplit).toBeGreaterThan(light!);
    expect(geometry.index!.count).toBe(lightSplitAt! + lightSplit!);
    // The diagonal that both lists share got one new point, not two.
    const places = new Set(Array.from({ length: geometry.attributes['position']!.count }, (_, i) => `${geometry.attributes['position']!.getX(i)} ${geometry.attributes['position']!.getY(i)}`));
    expect(places.size).toBe(geometry.attributes['position']!.count);
  });

  it('stays with its part in a merged whole, also beside one without', () => {
    const parts = [square(1, 0), square(1, 10, false), square(1, 20)];
    refine(parts[0]!, 1);
    const whole = joined(parts)!;
    const [start, model, splitAt, split] = whole.userData['dents'] as number[];
    const [lightAt, light, lightSplitAt, lightSplit] = whole.userData['light'] as number[];
    const of = (geometry: BufferGeometry, which: 'dents' | 'light', from: 0 | 2) => {
      const ranges = (geometry.userData[which] ?? [0, 6, 0, 6]) as number[];
      return corners(geometry, ranges[from]!, ranges[from + 1]!);
    };
    expect(whole.drawRange).toEqual({ start: 0, count: model });
    expect(corners(whole, start!, model!)).toEqual(parts.flatMap((part) => corners(part, 0, 6)));
    expect(corners(whole, splitAt!, split!)).toEqual(parts.flatMap((part) => of(part, 'dents', 2)));
    expect(corners(whole, lightAt!, light!)).toEqual(parts.flatMap((part) => of(part, 'light', 0)));
    expect(corners(whole, lightSplitAt!, lightSplit!)).toEqual(parts.flatMap((part) => of(part, 'light', 2)));
  });
});

describe.each(BUILT_MODELS)('the %s from behind', (id) => {
  const car = fitCar(id, materials);
  const view = { driving: true, hit: false, carInverse: new Matrix4() };
  drawByView(car.group, LAYER.DETAIL_NO_REFLECT, car.spec, view);
  car.choose(defaultVehicleConfig(id));
  const triangles = (from: PerspectiveCamera, hits: readonly number[] = INTACT) => {
    view.hit = hits.some((value) => value > 0);
    car.loosen(hits, 30, 4);
    car.group.updateMatrixWorld(true);
    return shown(car.group).reduce((sum, mesh) => sum + draw(mesh, from)[1], 0);
  };
  const behind = camera([0, 2.3, 7]);
  // Less than 2 m behind the tail, with the whole car in view.
  const near = camera([0, 1.6, 3.9]);
  const model = triangles(behind);
  car.lighten();
  readyForDents(car.group.children, car.spec, LONGEST_EDGE.near);
  car.merge();

  it('is drawn with far fewer triangles, and in full from close by or when not driving', () => {
    expect(triangles(near)).toBe(model);
    expect(triangles(behind)).toBeLessThan(0.65 * model);
    view.driving = false;
    expect(triangles(behind)).toBe(model);
    view.driving = true;
  });

  it('keeps the light shape while damaged, split so that it can bend', () => {
    const light = triangles(behind);
    const split = triangles(behind, TOUCHED);
    expect(split).toBeGreaterThan(light);
    expect(split).toBeLessThan(0.65 * triangles(near, TOUCHED));
    expect(triangles(behind, WRECKED)).toBe(split);
    expect(triangles(behind)).toBe(light);
  });

  it('draws nothing that lies outside the view, unless the car is damaged', () => {
    const [x, y, z] = eyeOf(id, 'bumper');
    const bumper = camera([x, y, z]);
    // The model reaches a little past the nose that the camera is placed by.
    expect(triangles(bumper)).toBeLessThan(0.01 * model);
    expect(triangles(bumper, TOUCHED)).toBeGreaterThan(model / 2);
    // Never anything that could be seen: every side, from near and far, and with another choice of wheels.
    car.choose(parseVehicleConfig({ ...defaultVehicleConfig(id), parts: { rims: 'mesh', tyres: 'rally', hood: 'vented' } }));
    car.loosen(INTACT, 30, 4);
    view.hit = false;
    car.group.updateMatrixWorld(true);
    let skipped = 0;
    for (const at of [[x, y, z], [0, 0.5, -3], [3, 1, 0], [0, 3, 3], [0, 0.3, 2.6]]) {
      for (let turn = 0; turn < 8; turn++) {
        const from = camera(at, (turn * Math.PI) / 4);
        for (const mesh of shown(car.group)) {
          if (draw(mesh, from)[1] > 0) continue;
          skipped++;
          expect(anyInView(mesh, from), `${mesh.name} from ${at} turned ${turn}`).toBe(false);
        }
      }
    }
    expect(skipped).toBeGreaterThan(20);
    car.choose(defaultVehicleConfig(id));
  });

  it('makes nothing new when the camera moves or the car is first hit', () => {
    triangles(behind);
    const before = held(car.group);
    for (const from of [behind, near, camera(eyeOf(id, 'bumper')), camera(eyeOf(id, 'hood'))]) for (const hits of [INTACT, TOUCHED, WRECKED]) triangles(from, hits);
    const after = held(car.group);
    expect(after.length).toBe(before.length);
    expect(after.every((thing, i) => thing === before[i])).toBe(true);
  });
});
