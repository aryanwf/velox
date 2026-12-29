import { InstancedMesh, MeshBasicMaterial, Scene } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { LightRegistry } from '../../src/core/lights';
import { defaultVehicleConfig, type VehicleConfig } from '../../src/core/vehicleConfig';
import type { FrameInfo, GameContext } from '../../src/core/types';
import { createRivalState } from '../../src/game/racer';
import { longDrive } from '../longDrive';
import { allCars } from './carFiles';

vi.mock('three/examples/jsm/loaders/GLTFLoader.js', async () => (await import('./carFiles')).loaderFromDisk());

/** A canvas that takes every drawing call and draws nothing. */
const canvas: unknown = new Proxy(function () {}, { get: (_, key) => (key === Symbol.toPrimitive ? () => 0 : canvas), apply: () => canvas, set: () => true });
vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => canvas }) });

const { CAR_MODELS } = await import('../../src/vehicles/carModels');
await allCars();
const { createRivals } = await import('../../src/vehicles/rivals');

const star = (): VehicleConfig => {
  const config = defaultVehicleConfig('h7');
  config.parts.rims = 'star';
  return config;
};

describe('the wheels of rivals', () => {
  it('take no more draws until two cars of a model are on different ones', () => {
    const drive = longDrive();
    const scene = new Scene();
    const changed = vi.fn();
    drive.bus.on('scene:changed', changed);
    const ctx = { scene, space: drive.space, track: drive.track, bus: drive.bus, lights: new LightRegistry(), surfaces: { standard: () => new MeshBasicMaterial() } } as unknown as GameContext;
    const update = createRivals(ctx, CAR_MODELS);
    const loaded = scene.children.length;
    const field = (...configs: VehicleConfig[]) => configs.map((config, i) => createRivalState(i, { name: `r${i}`, kind: 'racer', style: { pace: 0, caution: 0, skill: 0 }, config }));
    const draw = (rivals: ReturnType<typeof field>) => {
      update({ sim: { player: drive.sim.player, rivals }, alpha: 1, time: 1, dt: 0 } as unknown as FrameInfo, 'h7');
      return (scene.children as InstancedMesh[]).filter((mesh) => mesh.visible && mesh.count > 0);
    };
    const wheels = (meshes: InstancedMesh[]) => meshes.filter((mesh) => /-wheel[FR]$/.test(mesh.name));

    const stock = draw(field(defaultVehicleConfig('h7'), defaultVehicleConfig('h7')));
    expect(scene.children).toHaveLength(loaded);
    // Both near and both in the mirror: a batch for each axle in each.
    expect(wheels(stock)).toHaveLength(4);

    const mixed = draw(field(defaultVehicleConfig('h7'), star()));
    expect(mixed).toHaveLength(stock.length + 4);
    expect(wheels(mixed).map((mesh) => mesh.count)).toEqual(Array(8).fill(2));
    const made = scene.children.filter((node) => /^rivals-h7-\d+-/.test(node.name)) as InstancedMesh[];
    expect(made.length).toBeGreaterThan(0);
    // The same shaders: they differ in their points only.
    const layout = (name: string) => Object.keys((scene.getObjectByName(name) as InstancedMesh).geometry.attributes).sort();
    expect(layout(made.find((mesh) => mesh.name.endsWith('-mid-wheelF'))!.name)).toEqual(layout('rivals-h7-mid-wheelF'));

    // Nobody on the factory's: theirs are not drawn and not on the graphics card, so there are no more draws than before.
    const alike = draw(field(star(), star()));
    expect(alike).toHaveLength(stock.length);
    expect(scene.getObjectByName('rivals-h7-mid-wheelF')!.userData['cold']).toBe(true);
    // A ghost or a car that turns see-through beside the player's may still be the factory's.
    expect(scene.getObjectByName('rivals-h7-ghost-wheelF')!.userData['cold']).toBe(false);

    const freed = vi.fn();
    for (const mesh of made) mesh.geometry.addEventListener('dispose', freed);
    draw([]);
    expect(scene.children).toHaveLength(loaded);
    expect(freed).toHaveBeenCalledTimes(made.length);
    expect(changed.mock.calls.length).toBeGreaterThan(0);
  });
});
