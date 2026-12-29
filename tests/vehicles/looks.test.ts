import { Color, InstancedMesh, Matrix4, Mesh, MeshBasicMaterial, Scene, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { LightRegistry } from '../../src/core/lights';
import { defaultVehicleConfig, parseVehicleConfig, RIDE_DROP, VEHICLE_MODELS, type PartId, type VehicleConfig } from '../../src/core/vehicleConfig';
import type { FrameInfo, GameContext, PlayerState } from '../../src/core/types';
import { PLAYER_SPECS } from '../../src/core/vehicleSpecs';
import { createRivalState } from '../../src/game/racer';
import { beamColor } from '../../src/render/vehicleLights';
import { longDrive } from '../longDrive';
import { allCars } from './carFiles';

vi.mock('three/examples/jsm/loaders/GLTFLoader.js', async () => (await import('./carFiles')).loaderFromDisk());

/** A canvas that takes every drawing call and draws nothing. */
const canvas: unknown = new Proxy(function () {}, { get: (_, key) => (key === Symbol.toPrimitive ? () => 0 : canvas), apply: () => canvas, set: () => true });
vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => canvas }) });

const { CAR_MODELS, fitCar } = await import('../../src/vehicles/carModels');
await allCars();
const { createRivals } = await import('../../src/vehicles/rivals');
const { LONGEST_EDGE, readyForDents } = await import('../../src/vehicles/damage');
const { paintZones, tinted } = await import('../../src/vehicles/heroMaterial');

const made = (model: VehicleConfig['model'], change: (config: VehicleConfig) => void = () => {}): VehicleConfig => {
  const config = defaultVehicleConfig(model);
  change(config);
  return config;
};
const bare = (config: VehicleConfig) => (config.parts.spoiler = 'none');

const drive = longDrive();
const scene = new Scene();
const ctx = { scene, space: drive.space, track: drive.track, bus: drive.bus, lights: new LightRegistry(), surfaces: { standard: () => new MeshBasicMaterial() } } as unknown as GameContext;
// Before any car is fitted, as in the game.
const update = createRivals(ctx, CAR_MODELS);

describe('rivals with another look', () => {
  const field = (...configs: VehicleConfig[]) => configs.map((config, i) => createRivalState(i, { name: `r${i}`, kind: 'racer', style: { pace: 0, caution: 0, skill: 0 }, config }));
  const draw = (rivals: ReturnType<typeof field>) => {
    update({ sim: { player: drive.sim.player, rivals }, alpha: 1, time: 1, dt: 0 } as unknown as FrameInfo, 'h7');
    return (scene.children as InstancedMesh[]).filter((mesh) => mesh.visible && mesh.count > 0);
  };
  const triangles = (meshes: InstancedMesh[], name: RegExp) => meshes.filter((mesh) => name.test(mesh.name)).reduce((sum, mesh) => sum + mesh.geometry.index!.count / 3, 0);

  it('leave the spoiler off with no more draws, unless both bodies of a model are out', () => {
    const stock = draw(field(made('rally'), made('rally')));
    const withWing = triangles(stock, /^rivals-rally-mid-body$/);
    const without = draw(field(made('rally', bare), made('rally', bare)));
    expect(without).toHaveLength(stock.length);
    expect(triangles(without, /^rivals-rally-bare-mid-body$/)).toBeLessThan(withWing);
    expect(scene.getObjectByName('rivals-rally-mid-body')!.userData['cold']).toBe(true);
    expect(scene.getObjectByName('rivals-rally-mid-glass')!.userData['cold']).toBe(false);
    const both = draw(field(made('rally'), made('rally', bare)));
    // Body and lettering, near and in the mirror.
    expect(both.length - stock.length).toBeLessThanOrEqual(4);
  });

  it('wear the body kit on a body of their own, and only then', () => {
    const stock = draw(field(made('gt'), made('gt')));
    const plain = triangles(stock, /^rivals-gt-mid-body$/);
    const kit = (config: VehicleConfig) => Object.assign(config.parts, { frontBumper: 'splitter', sideSkirts: 'deep', rearBumper: 'race' });
    const dressed = draw(field(made('gt', kit), made('gt', kit)));
    expect(dressed).toHaveLength(stock.length);
    expect(triangles(dressed, /^rivals-gt-splitter-deep-race-mid-body$/)).toBeGreaterThan(plain);
    // The factory's spoiler stays on beside the kit.
    expect(scene.getObjectByName('rivals-gt-mid-body')!.userData['cold']).toBe(true);
  });

  it('sit lower on wheels that stay on the road', () => {
    const at = (config: VehicleConfig) => {
      const rivals = field(config);
      const meshes = draw(rivals);
      const body = meshes.find((mesh) => /-mid-body$|-far-body$/.test(mesh.name))!;
      const wheel = meshes.find((mesh) => /(mid|far)-wheelF$/.test(mesh.name))!;
      const matrix = new Matrix4();
      body.getMatrixAt(0, matrix);
      const height = new Vector3().setFromMatrixPosition(matrix).y;
      return { height, axle: height + wheel.geometry.getAttribute('aHub').getY(0) };
    };
    const factory = at(made('gt'));
    const lowest = at(made('gt', (c) => (c.parts.ride = 'lowest')));
    expect(factory.height - lowest.height).toBeCloseTo(RIDE_DROP.lowest);
    expect(lowest.axle).toBeCloseTo(factory.axle);
  });
});

describe('the player’s car', () => {
  const materials = { body: new MeshBasicMaterial(), decals: new MeshBasicMaterial(), glass: new MeshBasicMaterial() };

  it.each(VEHICLE_MODELS)('%s can go without its spoiler and sit at another height', (model) => {
    const car = fitCar(model, materials);
    readyForDents(car.group.children, car.spec, LONGEST_EDGE.near);
    const spoiler: Mesh[] = [];
    car.group.traverse((node) => /^(far_)?(decal_)?spoiler_/.test(node.name) && spoiler.push(node as Mesh));
    expect(spoiler.length).toBeGreaterThan(0);
    const own = spoiler.reduce((sum, node) => sum + (node.geometry.index?.count ?? 0) / 3, 0);
    car.merge();
    /** Triangles on screen: the merged wholes and the parts drawn by themselves. */
    const drawn = (): number => {
      let sum = 0;
      car.group.traverseVisible((node) => {
        const geometry = (node as Mesh).geometry;
        if (geometry?.index) sum += Math.min(geometry.index.count, geometry.drawRange.count) / 3;
      });
      return sum;
    };
    car.choose(made(model));
    const whole = drawn();
    car.choose(made(model, (c) => (bare(c), (c.parts.ride = 'low'))));
    expect(whole - drawn()).toBe(own);
    // Hit everywhere, nothing of it comes back to hang loose.
    car.loosen([1, 1, 1, 1, 1, 1], 30, 4);
    expect(spoiler.every((node) => !node.visible && node.userData['cold'])).toBe(true);
    car.loosen([0, 0, 0, 0, 0, 0], 30, 4);
    const player = { speed: 0, podSteer: 0 } as PlayerState;
    car.move(player, 0, 0);
    expect(car.drop).toBe(RIDE_DROP.low);
    const axle = PLAYER_SPECS[model].wheels[0]!.position[1] + RIDE_DROP.low;
    expect(car.group.children.some((node) => Math.abs(node.position.y - axle) < 1e-9)).toBe(true);
    // On a bump, no further into the arch than at the factory's height.
    const bump = { speed: 0, wheels: PLAYER_SPECS[model].wheels.map(() => ({ travel: 0.06, steer: 0, spin: 0, camber: 0, brakeHeat: 0 })) } as unknown as PlayerState;
    car.move(bump, 0, 0);
    expect(car.group.children.some((node) => Math.abs(node.position.y - PLAYER_SPECS[model].wheels[0]!.position[1] - 0.06) < 1e-9)).toBe(true);
    car.choose(made(model));
    expect(drawn()).toBe(whole);
    expect(car.drop).toBe(0);
  });
});

describe('the spoilers built in code', () => {
  const on = (spoiler: PartId<'spoiler'>) => (config: VehicleConfig) => (config.parts.spoiler = spoiler);

  it('cost rivals no more draws, unless two of one model are out', () => {
    const count = (...configs: VehicleConfig[]) => {
      update({ sim: { player: drive.sim.player, rivals: configs.map((config, i) => createRivalState(i, { name: `r${i}`, kind: 'racer', style: { pace: 0, caution: 0, skill: 0 }, config })) }, alpha: 1, time: 1, dt: 0 } as unknown as FrameInfo, 'h7');
      return (scene.children as InstancedMesh[]).filter((mesh) => mesh.visible && mesh.count > 0).map((mesh) => mesh.name);
    };
    const stock = count(made('muscle'), made('muscle'));
    const winged = count(made('muscle', on('gt')), made('muscle', (c) => (on('gt')(c), (c.spoilerFinish = 'carbon'))));
    expect(winged).toHaveLength(stock.length);
    expect(winged).toContain('rivals-muscle-gt-mid-body');
    expect(winged).not.toContain('rivals-muscle-mid-body');
    // Body and lettering, near and in the mirror.
    expect(count(made('muscle', on('gt')), made('muscle', on('lip'))).length - stock.length).toBeLessThanOrEqual(4);
  });
});

describe('a friend’s car without its spoiler', () => {
  it.each(VEHICLE_MODELS.filter((model) => model !== 'rally'))('%s is whole, after the player’s car has taken its parts', (model) => {
    fitCar(model, { body: new MeshBasicMaterial(), decals: new MeshBasicMaterial(), glass: new MeshBasicMaterial() });
    update({ sim: { player: drive.sim.player, rivals: [createRivalState(0, { name: 'r', kind: 'remote', style: { pace: 0, caution: 0, skill: 0 }, config: made(model, bare) })] }, alpha: 1, time: 1, dt: 0 } as unknown as FrameInfo, 'rally');
    for (const place of ['mid', 'far', 'mirror']) {
      const mesh = scene.getObjectByName(`rivals-${model}-bare-${place}-body`) as InstancedMesh;
      expect(mesh.geometry.index!.count).toBeGreaterThan(3000);
    }
  });
});

describe('colours', () => {
  it('keep the spoiler on the cars that look unfinished without', () => {
    const bareOnes = VEHICLE_MODELS.filter((model) => parseVehicleConfig(made(model, bare)).parts.spoiler === 'none');
    expect(bareOnes).toEqual(['hatch', 'rally']);
  });

  const zones = (config: VehicleConfig): string[] => {
    const out: string[] = [];
    paintZones(config, (_, color: Color) => out.push(color.getHexString()));
    return out;
  };

  it('of a car as sold are those of before', () => {
    for (const model of VEHICLE_MODELS) {
      const out = zones(made(model));
      // ZONES in heroMaterial.ts.
      expect([out[11], out[13], out[21], out[22]]).toEqual(['e6f1ff', '1c1a18', '17161a', 'a01414']);
      expect(tinted(made(model))).toBe(0);
    }
  });

  it('chosen reach their zones, and the glass says that it is tinted', () => {
    const config = made('gt', (c) => Object.assign(c, { head: '#ffc21a', glass: '#14325a', interior: { dash: '#111111', leather: '#222222', belt: '#333333' } }));
    const out = zones(config);
    expect([out[11], out[13], out[21], out[22]]).toEqual(['ffc21a', '111111', '222222', '333333']);
    expect(tinted(config)).toBe(1);
  });

  it('of headlamps keep the road as brightly lit', () => {
    const light = (c: Color) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
    const factory = beamColor('#e6f1ff', new Color());
    expect(factory.toArray()).toEqual([0.93, 0.97, 1]);
    for (const head of ['#ffc21a', '#7fb2ff', '#ff3b30', '#000000']) expect(light(beamColor(head, new Color()))).toBeCloseTo(light(factory));
  });
});
