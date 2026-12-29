/** A start unpacks the stock car only. The others are built when they are asked for. */
import { MeshBasicMaterial, Scene, type InstancedMesh } from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { FrameInfo, GameContext } from '../../src/core/types';
import { defaultVehicleConfig } from '../../src/core/vehicleConfig';
import { createRivalState } from '../../src/game/racer';
import { longDrive } from '../longDrive';

vi.mock('three/examples/jsm/loaders/GLTFLoader.js', async () => (await import('./carFiles')).loaderFromDisk());

/** A canvas that takes every drawing call and draws nothing. */
const canvas: unknown = new Proxy(function () {}, { get: (_, key) => (key === Symbol.toPrimitive ? () => 0 : canvas), apply: () => canvas, set: () => true });
vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => canvas }) });
vi.stubGlobal('Path2D', class {
  moveTo() {}
  lineTo() {}
});

const { CAR_MODELS, carsOf, loadCar } = await import('../../src/vehicles/carModels');
const { createRivals } = await import('../../src/vehicles/rivals');
const { createHero } = await import('../../src/vehicles/hero');
type BuiltModel = keyof typeof CAR_MODELS;

const drive = longDrive();
const scene = new Scene();
const ctx = {
  scene,
  space: drive.space,
  track: drive.track,
  bus: drive.bus,
  surfaces: { standard: () => new MeshBasicMaterial(), bend: <T>(material: T) => material },
} as unknown as GameContext;

const rivals = createRivals(ctx, CAR_MODELS);
const build = async (id: BuiltModel) => {
  await loadCar(id);
  for (const _ of rivals.adding(id));
  hero.add(id);
};
const needed: (readonly BuiltModel[])[] = [];
let arrive = Promise.resolve();
const hero = createHero(ctx, (ids) => {
  needed.push(ids);
  return (arrive = Promise.all(ids.map(build)).then(() => {}));
});

const drawn = () => (scene.children as InstancedMesh[]).filter((mesh) => mesh.visible && mesh.count > 0).map((mesh) => mesh.name);

describe('cars that are not unpacked yet', () => {
  it('are those a look is made of, the car that lends its rims included', () => {
    const config = defaultVehicleConfig('h7');
    expect(carsOf(config)).toEqual(['h7']);
    config.parts.rims = 'star';
    expect(carsOf(config)).toEqual(['h7', 'hyper', 'hyper']);
  });

  it('are left out of the field until they are added', async () => {
    const field = ['h7', 'muscle'].map((model, i) => createRivalState(i, { name: model, kind: 'racer', style: { pace: 0, caution: 0, skill: 0 }, config: defaultVehicleConfig(model as BuiltModel) }));
    const draw = () => rivals({ sim: { player: drive.sim.player, rivals: field }, alpha: 1, time: 1, dt: 0 } as unknown as FrameInfo, 'h7');
    expect(rivals.ready(field[1]!.config)).toBe(false);
    draw();
    expect(drawn().some((name) => name.startsWith('rivals-h7-'))).toBe(true);
    expect(drawn().some((name) => name.startsWith('rivals-muscle-'))).toBe(false);
    await loadCar('muscle');
    for (const _ of rivals.adding('muscle'));
    // Nothing of it is for the graphics card before a car of the field is one.
    expect(scene.getObjectByName('rivals-muscle-mid-body')!.userData['cold']).toBe(true);
    expect(rivals.ready(field[1]!.config)).toBe(true);
    draw();
    expect(drawn().some((name) => name.startsWith('rivals-muscle-'))).toBe(true);
    expect(scene.getObjectByName('rivals-muscle-mid-body')!.userData['cold']).toBe(false);
  });

  it('keep the car before on screen, and the last one asked for takes its place', async () => {
    hero.applyConfig(defaultVehicleConfig('gt'));
    expect([hero.config.model, hero.waiting]).toEqual(['h7', true]);
    const first = arrive;
    hero.applyConfig(defaultVehicleConfig('hatch'));
    await Promise.all([first, arrive]);
    expect([hero.config.model, hero.waiting]).toEqual(['hatch', false]);
    expect(needed).toEqual([['gt'], ['hatch']]);
  });

  it('are not waited for when an earlier one is chosen again', async () => {
    hero.applyConfig(defaultVehicleConfig('rally'));
    hero.applyConfig(defaultVehicleConfig('h7'));
    await arrive;
    expect([hero.config.model, hero.waiting]).toEqual(['h7', false]);
  });
});
