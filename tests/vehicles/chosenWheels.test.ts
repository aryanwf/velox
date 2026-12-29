import { Group, Mesh, MeshBasicMaterial, PerspectiveCamera, type BufferGeometry } from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { GameContext, PlayerState, SurfaceExtension } from '../../src/core/types';
import { defaultVehicleConfig, type VehicleConfig, type VehicleModelId } from '../../src/core/vehicleConfig';
import { longDrive } from '../longDrive';
import { allCars } from './carFiles';

vi.mock('three/examples/jsm/loaders/GLTFLoader.js', async () => (await import('./carFiles')).loaderFromDisk());

/** A canvas that takes every drawing call and draws nothing. */
const canvas: unknown = new Proxy(function () {}, { get: (_, key) => (key === Symbol.toPrimitive ? () => 0 : canvas), apply: () => canvas, set: () => true });
vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => canvas }) });
vi.stubGlobal('Path2D', class {
  moveTo() {}
  lineTo() {}
});

const { CAR_MODELS } = await import('../../src/vehicles/carModels');
const { createHero } = await import('../../src/vehicles/hero');
await allCars();
const { createWheelShapes, wheelSet } = await import('../../src/vehicles/wheelShapes');

/** Every triangle of the geometries, as sums of hashes of everything its corners carry, whatever holds it. */
function triangles(geometries: readonly BufferGeometry[]): [count: number, sum: number] {
  let count = 0;
  let sum = 0;
  const bits = new Float64Array(1);
  const ints = new Int32Array(bits.buffer);
  for (const geometry of geometries) {
    const index = geometry.index!;
    const end = Math.min(index.count, geometry.drawRange.start + geometry.drawRange.count);
    for (let i = geometry.drawRange.start; i < end; i += 3) {
      let hash = 0;
      for (let k = 0; k < 3; k++) {
        for (const name of Object.keys(geometry.attributes).sort()) {
          const from = geometry.getAttribute(name);
          for (let c = 0; c < from.itemSize; c++) {
            bits[0] = from.getComponent(index.getX(i + k), c);
            hash = (Math.imul(hash, 31) + (ints[0]! ^ ints[1]!)) | 0;
          }
        }
      }
      count++;
      sum = (sum + (hash >>> 0)) % 0x100000000;
    }
  }
  return [count, sum];
}

const shapes = createWheelShapes(CAR_MODELS);

function setUp() {
  const drive = longDrive();
  const ctx = {
    surfaces: {
      standard: (_: unknown, __: unknown, extension?: SurfaceExtension) => Object.assign(new MeshBasicMaterial(), { userData: { extension } }),
      bend: <T>(material: T) => material,
    },
    bus: drive.bus,
    track: drive.track,
    camera: new PerspectiveCamera(),
    preferences: { cameraView: 'chase' },
  } as unknown as GameContext;
  const changed = vi.fn();
  drive.bus.on('scene:changed', changed);
  const hero = createHero(ctx);
  const update = (hits: number[]) => hero.update({ ...(drive.sim.player as PlayerState), hits }, 0, 0, 0, 100, 1, 1);
  const car = (model: VehicleModelId) => hero.group.getObjectByName(`car-${model}`) as Group;
  return { hero, update, car, changed };
}

/** The meshes on screen that turn with the wheels, by corner and by full model or light copy. */
function spinning(car: Group): Mesh[][] {
  const out: Mesh[][] = [];
  for (const hub of car.children) {
    // The steering wheel turns in a group of its own as well.
    const spinner = hub.children.find((node) => node.children.some((child) => child.name.startsWith('rims_')));
    if (!spinner) continue;
    const meshes = spinner.children.filter((node): node is Mesh => node instanceof Mesh && node.visible);
    for (const layer of new Set(meshes.map((mesh) => mesh.layers.mask))) out.push(meshes.filter((mesh) => mesh.layers.mask === layer));
  }
  return out;
}

/** What should be on each of those: the chosen rim and tyre, and the car's own brake disc. */
function wanted(config: VehicleConfig) {
  const model = config.model as 'gt';
  const file = (name: string) => (CAR_MODELS[model]!.children.find((node) => node.name === name) as Mesh).geometry;
  const out: [number, number][] = [];
  for (const end of ['F', 'F', 'R', 'R'] as const) {
    for (const level of ['', 'far_'] as const) {
      const parts = [shapes.get(model, level, 'rims', end, wheelSet(config))!, shapes.get(model, level, 'tyres', end, wheelSet(config))!, file(`${level}disc_${end}`)];
      out.push(triangles(parts));
    }
  }
  return out;
}

const onScreen = (car: Group) => spinning(car).map((meshes) => triangles(meshes.map((mesh) => mesh.geometry)));
const sorted = (list: [number, number][]) => [...list].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
const INTACT = [0, 0, 0, 0, 0, 0];
const WRECKED = [1, 1, 1, 1, 1, 1];

const chosen = (rims: 'star' | 'dish' | 'fine'): VehicleConfig => {
  const config = defaultVehicleConfig('gt');
  Object.assign(config.parts, { rims, rimSize: 'large', tyres: 'rally' });
  config.wheelPaint = { rim: { color: '#b8913f', finish: 'pearl' }, caliper: '#24407a' };
  return config;
};

/** What the shader of the car is given as colours, zone by zone. */
function colours(mesh: Mesh): string[] {
  const shader = { uniforms: {} as Record<string, { value: unknown }>, vertexShader: '', fragmentShader: '' };
  ((mesh.material as MeshBasicMaterial).userData['extension'] as SurfaceExtension).patch(shader as never);
  return (shader.uniforms['uZoneColor']!.value as { getHexString(): string }[]).map((color) => `#${color.getHexString()}`);
}

describe('the chosen wheels on the car as it is drawn', () => {
  const { hero, update, car, changed } = setUp();
  const check = (config: VehicleConfig) => {
    const gt = car('gt');
    const meshes = spinning(gt);
    // One draw for rim, tyre and disc together, on four corners, and as many for the mirror.
    expect(meshes.map((list) => list.length)).toEqual(Array(8).fill(1));
    expect(sorted(onScreen(gt))).toEqual(sorted(wanted(config)));
  };
  const drawn = () => {
    const out: BufferGeometry[] = [];
    car('gt').traverse((node) => {
      if (node instanceof Mesh && !node.userData['cold']) out.push(node.geometry);
    });
    return out;
  };

  it('are there after a choice in the garage, in the chosen colours', () => {
    hero.applyConfig(defaultVehicleConfig('gt'));
    update(INTACT);
    check(defaultVehicleConfig('gt'));
    hero.applyConfig(chosen('star'));
    update(INTACT);
    check(chosen('star'));
    const rim = spinning(car('gt'))[0]![0]!;
    expect(colours(rim)).toEqual(expect.arrayContaining(['#b8913f', '#24407a']));
  });

  it('stay through damage, repair and a second race, with nothing made anew', () => {
    const before = drawn();
    const freed = vi.fn();
    for (const geometry of before) geometry.addEventListener('dispose', freed);
    const emitted = changed.mock.calls.length;
    for (const hits of [WRECKED, INTACT]) {
      update(hits);
      check(chosen('star'));
    }
    hero.applyConfig(chosen('star'));
    update(INTACT);
    check(chosen('star'));
    const painted = chosen('star');
    painted.paint.primary = { color: '#2e8b57', finish: 'matte' };
    hero.applyConfig(painted);
    update(INTACT);
    check(painted);
    expect(drawn()).toHaveLength(before.length);
    drawn().forEach((geometry, i) => expect(geometry).toBe(before[i]));
    expect(freed).not.toHaveBeenCalled();
    expect(changed.mock.calls.length).toBe(emitted);
  });

  it('take the place of the ones before, which give their room back', () => {
    const old = spinning(car('gt')).map((meshes) => meshes[0]!.geometry);
    const freed = new Set<BufferGeometry>();
    for (const geometry of old) geometry.addEventListener('dispose', () => freed.add(geometry));
    for (const rims of ['dish', 'fine', 'dish'] as const) {
      hero.applyConfig(chosen(rims));
      update(INTACT);
      check(chosen(rims));
    }
    expect(freed).toEqual(new Set(old));
    // Both sides of an axle share one whole: two axles, full model and light copy.
    expect(new Set(spinning(car('gt')).map((meshes) => meshes[0]!.geometry)).size).toBe(4);
  });

  it('are still there after another car was shown', () => {
    hero.applyConfig(defaultVehicleConfig('muscle'));
    update(INTACT);
    hero.applyConfig(chosen('star'));
    update(INTACT);
    check(chosen('star'));
    hero.applyConfig(defaultVehicleConfig('gt'));
    update(INTACT);
    check(defaultVehicleConfig('gt'));
  });
});
