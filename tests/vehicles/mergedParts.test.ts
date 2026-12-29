import { readFileSync } from 'node:fs';
import { Mesh, MeshBasicMaterial, Vector3, type BufferGeometry, type Object3D } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { LAYER } from '../../src/core/stages';
import type { PlayerState } from '../../src/core/types';
import { defaultVehicleConfig, parseVehicleConfig, PART_CATALOG, rimsFor, type VehicleConfig } from '../../src/core/vehicleConfig';
import { BUILT_MODELS, fitCar, type FittedCar } from '../../src/vehicles/carModels';
await allCars();
import { LONGEST_EDGE, readyForDents } from '../../src/vehicles/damage';
import { allCars } from './carFiles';

// The real models, read from disk: there is no server to load them from.
vi.mock('three/examples/jsm/loaders/GLTFLoader.js', async (original) => {
  const { GLTFLoader } = await original<typeof import('three/examples/jsm/loaders/GLTFLoader.js')>();
  return {
    GLTFLoader: class extends GLTFLoader {
      override async loadAsync(url: string) {
        const file = readFileSync(`${process.cwd()}${url.replace(/\?.*$/, '')}`);
        return this.parseAsync(new Uint8Array(file).buffer, '');
      }
    },
  };
});

const materials = { body: new MeshBasicMaterial(), decals: new MeshBasicMaterial(), glass: new MeshBasicMaterial() };
const INTACT = [0, 0, 0, 0, 0, 0];
const PLAYER = { speed: 30, podSteer: 0.2 } as PlayerState;

const drawn = (car: FittedCar): Mesh[] => {
  const out: Mesh[] = [];
  const walk = (node: Object3D) => {
    if (!node.visible) return;
    if (node instanceof Mesh) out.push(node);
    node.children.forEach(walk);
  };
  walk(car.group);
  return out;
};

/**
 * Every triangle on screen, by material and layer, with where its corners are in the car and what they carry. Sums of
 * hashes, so that neither the order of the triangles nor which mesh holds them counts.
 */
function picture(car: FittedCar): Record<string, [triangles: number, sum: number]> {
  car.group.updateMatrixWorld(true);
  const out: Record<string, [number, number]> = {};
  const at = new Vector3();
  const bits = new Float64Array(1);
  const ints = new Int32Array(bits.buffer);
  for (const mesh of drawn(car)) {
    const { geometry } = mesh;
    const key = `${Object.values(materials).indexOf(mesh.material as MeshBasicMaterial)} ${mesh.layers.mask}`;
    const entry = (out[key] ??= [0, 0]);
    const index = geometry.index!;
    const names = Object.keys(geometry.attributes).sort();
    const end = Math.min(index.count, geometry.drawRange.start + geometry.drawRange.count);
    for (let i = geometry.drawRange.start; i < end; i += 3) {
      let hash = 0;
      for (let k = 0; k < 3; k++) {
        const v = index.getX(i + k);
        for (const name of names) {
          const from = geometry.getAttribute(name);
          if (name === 'position') at.fromBufferAttribute(from, v).applyMatrix4(mesh.matrixWorld);
          for (let c = 0; c < from.itemSize; c++) {
            bits[0] = name === 'position' ? at.getComponent(c) : from.getComponent(v, c);
            hash = (Math.imul(hash, 31) + (ints[0]! ^ ints[1]!)) | 0;
          }
        }
      }
      entry[0]++;
      entry[1] = (entry[1] + (hash >>> 0)) % 0x100000000;
    }
  }
  return out;
}

const configs = (id: (typeof BUILT_MODELS)[number]): VehicleConfig[] => {
  const stock = defaultVehicleConfig(id);
  return [stock, parseVehicleConfig({ ...stock, parts: { ...stock.parts, rims: 'mesh', tyres: 'rally', hood: 'vented' } })];
};
const HURT = [INTACT, [1, 0.9, 0, 0, 0, 0], [0, 0, 0, 0, 1, 1], INTACT];

describe.each(BUILT_MODELS)('the merged %s', (id) => {
  const car = fitCar(id, materials);
  const shoot = (config: VehicleConfig, hits: readonly number[]) => {
    car.choose(config);
    car.move(PLAYER, 123, 4);
    car.loosen(hits, 30, 4);
    return { picture: picture(car), draws: drawn(car).filter((m) => m.layers.mask === 1 << LAYER.DETAIL_NO_REFLECT).length, light: drawn(car).filter((m) => m.layers.mask === 1 << LAYER.REFLECTION_ONLY).length };
  };
  // Each empty whole beside the parts it will be made of: render may build shaders for it as it stands.
  const empty: [whole: string[], part: string[]][] = [];
  car.group.traverse((node) => {
    if (!(node instanceof Mesh) || !node.name.startsWith('merged-')) return;
    const names = (mesh: Mesh) => Object.keys(mesh.geometry.attributes).sort();
    for (const other of node.parent!.children) {
      if (other instanceof Mesh && other !== node && other.material === node.material) empty.push([names(node), names(other)]);
    }
  });
  const model = configs(id).map((config) => shoot(config, INTACT).picture);
  readyForDents(car.group.children, car.spec, LONGEST_EDGE.near);
  const apart = configs(id).map((config) => HURT.map((hits) => shoot(config, hits)));
  car.merge();
  const together = configs(id).map((config) => HURT.map((hits) => shoot(config, hits)));
  // Back to the first choice: what was merged before is made again.
  const again = shoot(configs(id)[0]!, INTACT);

  it('puts the same triangles on screen, intact, damaged and with other wheels', () => {
    together.forEach((shots, c) => shots.forEach((shot, h) => expect(shot.picture, `config ${c}, damage ${h}`).toEqual(apart[c]![h]!.picture)));
    expect(again.picture).toEqual(apart[0]![0]!.picture);
  });

  it('draws the triangles of the model, value for value, while it is intact', () => {
    together.forEach((shots, c) => expect(shots[0]!.picture, `config ${c}`).toEqual(model[c]));
  });

  it('has the shaders of its parts while it is still empty', () => {
    expect(empty.length).toBeGreaterThan(20);
    for (const [whole, part] of empty) expect(whole).toEqual(part);
  });

  it('draws them in fewer pieces', () => {
    // Wheels: three parts each become one. Body: what rests becomes one in front, one behind.
    expect(apart[0]![0]!.draws - together[0]![0]!.draws).toBeGreaterThanOrEqual(11);
    expect(apart[0]![0]!.light - together[0]![0]!.light).toBeGreaterThanOrEqual(11);
  });

  it('draws every choice of wheels in as few pieces', () => {
    const stock = configs(id)[0]!;
    for (const { id: rims } of rimsFor(id)) {
      for (const { id: tyres } of PART_CATALOG.tyres) {
        for (const { id: rimSize } of PART_CATALOG.rimSize) {
          const { draws, light } = shoot({ ...stock, parts: { ...stock.parts, rims, tyres, rimSize } }, INTACT);
          expect([draws, light], `${rims} ${tyres} ${rimSize}`).toEqual([together[0]![0]!.draws, together[0]![0]!.light]);
        }
      }
    }
  });

  it('makes nothing new when the same is chosen again', () => {
    const stock = configs(id)[0]!;
    car.choose(stock);
    const held = () => {
      const all: unknown[] = [];
      car.group.traverse((node) => {
        const geometry = (node as Mesh<BufferGeometry>).geometry;
        if (geometry) all.push(geometry, ...Object.values(geometry.attributes), geometry.index);
      });
      return all;
    };
    const before = held();
    // As a change of paint or lettering does, and opening the garage.
    car.choose(structuredClone(stock));
    car.merge();
    const after = held();
    expect(after).toHaveLength(before.length);
    after.forEach((thing, i) => expect(thing).toBe(before[i]));
  });

  it('draws loose parts apart, from the buffers that are there already', () => {
    expect(together[0]![1]!.draws).toBeGreaterThan(together[0]![0]!.draws);
    expect(together[0]![3]!.draws).toBe(together[0]![0]!.draws);
    car.choose(configs(id)[0]!);
    const buffers = () => {
      const all = new Set<unknown>();
      car.group.traverse((node) => {
        const geometry = (node as Mesh<BufferGeometry>).geometry;
        if (!geometry || node.userData['cold']) return;
        for (const attribute of [...Object.values(geometry.attributes), geometry.index]) all.add(attribute);
      });
      return all;
    };
    // Everything that is not cold goes to the graphics card before a race; coming apart needs nothing else.
    car.loosen(INTACT, 30, 4);
    const before = buffers();
    car.loosen([1, 1, 1, 1, 1, 1], 30, 4);
    for (const mesh of drawn(car)) {
      expect(mesh.userData['cold']).toBeFalsy();
      for (const attribute of [...Object.values(mesh.geometry.attributes), mesh.geometry.index]) expect(before.has(attribute)).toBe(true);
    }
    car.loosen(INTACT, 30, 4);
  });
});
