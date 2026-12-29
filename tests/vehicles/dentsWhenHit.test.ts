import { InstancedMesh, Mesh, MeshBasicMaterial, Scene, type BufferGeometry, type Object3D } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { LightRegistry } from '../../src/core/lights';
import type { FrameInfo, GameContext } from '../../src/core/types';
import { defaultVehicleConfig, type VehicleModelId } from '../../src/core/vehicleConfig';
import { createRivalState } from '../../src/game/racer';
import { longDrive } from '../longDrive';
import { allCars } from './carFiles';

vi.mock('three/examples/jsm/loaders/GLTFLoader.js', async () => (await import('./carFiles')).loaderFromDisk());

/** A canvas that takes every drawing call and draws nothing. */
const canvas: unknown = new Proxy(function () {}, { get: (_, key) => (key === Symbol.toPrimitive ? () => 0 : canvas), apply: () => canvas, set: () => true });
vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => canvas }) });

const { BUILT_MODELS, CAR_MODELS, fitCar } = await import('../../src/vehicles/carModels');
await allCars();
const { createRivals } = await import('../../src/vehicles/rivals');
const { LONGEST_EDGE, readyForDents } = await import('../../src/vehicles/damage');

const INTACT = [0, 0, 0, 0, 0, 0];
/** A touch on one corner, far too light to loosen anything. */
const TOUCHED = [0, 0.0001, 0, 0, 0, 0];

/** Triangles that a mesh draws. */
const triangles = ({ geometry }: Mesh): number => {
  const { start, count } = geometry.drawRange;
  return Math.min(count, geometry.index!.count - start) / 3;
};

/** Everything that would have to go to the graphics card if it were new, with how often it was changed. */
const held = (root: Object3D): unknown[] => {
  const out: unknown[] = [];
  root.traverse((node) => {
    const geometry = (node as Mesh<BufferGeometry>).geometry;
    if (!geometry) return;
    out.push(geometry, geometry.index, geometry.index?.version);
    for (const attribute of Object.values(geometry.attributes)) out.push(attribute);
  });
  return out;
};
const same = (a: unknown[], b: unknown[]) => a.length === b.length && a.every((thing, i) => thing === b[i]);

describe('split dent triangles', () => {
  const drive = longDrive();
  const scene = new Scene();
  const ctx = { scene, space: drive.space, track: drive.track, bus: drive.bus, lights: new LightRegistry(), surfaces: { standard: () => new MeshBasicMaterial() } } as unknown as GameContext;
  // First, as in the game: the player's car takes its parts out of the model.
  const update = createRivals(ctx, CAR_MODELS);
  const materials = { body: new MeshBasicMaterial(), decals: new MeshBasicMaterial(), glass: new MeshBasicMaterial() };
  const cars = BUILT_MODELS.map((id) => fitCar(id, materials));

  it.each(cars.map((car, i) => [BUILT_MODELS[i], car] as const))('are drawn by the %s only while it is hit', (id, car) => {
    const drawn = () => {
      let sum = 0;
      car.group.traverseVisible((node) => node instanceof Mesh && (sum += triangles(node)));
      return sum;
    };
    const show = (hits: number[]) => {
      car.loosen(hits, 30, 4);
      return drawn();
    };
    car.choose(defaultVehicleConfig(id as VehicleModelId));
    const model = show(INTACT);
    readyForDents(car.group.children, car.spec, LONGEST_EDGE.near);
    car.merge();
    expect(show(INTACT)).toBe(model);
    const before = held(car.group);

    const split = show(TOUCHED);
    expect(split).toBeGreaterThan(model + 3000);
    // The same with parts coming off, repaired, and hit again.
    expect(show([1, 1, 1, 1, 1, 1])).toBe(split);
    expect(show(INTACT)).toBe(model);
    expect(show(TOUCHED)).toBe(split);
    expect(same(held(car.group), before)).toBe(true);

    // Other parts chosen while it is damaged, as after a restart in the garage.
    car.choose(defaultVehicleConfig(id as VehicleModelId));
    expect(show(TOUCHED)).toBe(split);
    expect(show(INTACT)).toBe(model);
  });

  it('are drawn by rivals of a model only while one of them is hit', () => {
    const rivals = (['h7', 'h7', 'gt'] as const).map((model, i) => createRivalState(i, { name: `r${i}`, kind: 'racer', style: { pace: 0, caution: 0, skill: 0 }, config: defaultVehicleConfig(model) }));
    for (const rival of rivals) Object.assign(rival, { s: drive.sim.player.s, x: drive.sim.player.x });
    const draw = (first: readonly number[], third: readonly number[] = INTACT) => {
      rivals[0]!.hits!.splice(0, 6, ...first);
      rivals[2]!.hits!.splice(0, 6, ...third);
      update({ sim: { player: drive.sim.player, rivals }, alpha: 1, time: 1, dt: 0 } as unknown as FrameInfo, 'h7');
      return Object.fromEntries((scene.children as InstancedMesh[]).filter((mesh) => mesh.visible && mesh.count > 0).map((mesh) => [mesh.name, triangles(mesh)]));
    };

    const intact = draw(INTACT);
    const before = held(scene);
    const hit = draw(TOUCHED);
    const changed = Object.keys(intact).filter((name) => hit[name] !== intact[name]);
    expect(changed.sort()).toEqual(['rivals-h7-mid-body', 'rivals-h7-mid-glass']);
    for (const name of changed) expect(hit[name]).toBeGreaterThan(intact[name]!);
    // The other model is split by its own hit only.
    const other = draw(INTACT, TOUCHED);
    expect(Object.keys(intact).filter((name) => other[name] !== intact[name]).sort()).toEqual(['rivals-gt-mid-body', 'rivals-gt-mid-glass']);
    expect(draw(INTACT)).toEqual(intact);
    expect(same(held(scene), before)).toBe(true);
    // As many as the model has.
    expect(intact['rivals-h7-mid-body']).toBeLessThan(hit['rivals-h7-mid-body']! - 4000);
    // The hit car drives off and leaves the near batch to the intact one of its model.
    draw(TOUCHED);
    rivals[0]!.s = rivals[0]!.prevS = drive.sim.player.s + 100;
    expect(draw(TOUCHED)['rivals-h7-mid-body']).toBe(intact['rivals-h7-mid-body']);
  });
});
