/** The queue that unpacks cars for createVehicles(): what is waited for, and what goes on after a car that fails. */
import { MeshBasicMaterial, PerspectiveCamera, Scene } from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { FrameInfo, GameContext, RivalState } from '../../src/core/types';
import { defaultVehicleConfig, type VehicleModelId } from '../../src/core/vehicleConfig';
import { createRivalState } from '../../src/game/racer';
import { longDrive } from '../longDrive';

vi.mock('three/examples/jsm/loaders/GLTFLoader.js', async () => {
  const { GLTFLoader } = await (await import('./carFiles')).loaderFromDisk();
  return {
    GLTFLoader: class extends GLTFLoader {
      override async loadAsync(url: string) {
        if (url.includes('muscle')) throw new Error('a broken file');
        return super.loadAsync(url);
      }
    },
  };
});

/** A canvas that takes every drawing call and draws nothing. */
const canvas: unknown = new Proxy(function () {}, { get: (_, key) => (key === Symbol.toPrimitive ? () => 0 : canvas), apply: () => canvas, set: () => true });
vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => canvas }) });
vi.stubGlobal('Path2D', class {
  moveTo() {}
  lineTo() {}
});
vi.stubGlobal('matchMedia', () => ({ matches: false }));
vi.stubGlobal('location', { search: '' });
vi.stubGlobal('navigator', { onLine: true });
const forgotten: string[] = [];
vi.stubGlobal('caches', { delete: async (name: string) => forgotten.push(name) > 0 });
vi.spyOn(console, 'error').mockImplementation(() => {});

const { createVehicles } = await import('../../src/vehicles');

const drive = longDrive();
const scene = new Scene();
const ctx = {
  scene,
  space: drive.space,
  track: drive.track,
  bus: drive.bus,
  camera: new PerspectiveCamera(),
  preferences: { cameraView: 'chase', reducedMotion: 'off' },
  surfaces: { standard: () => new MeshBasicMaterial(), bend: <T>(material: T) => material },
} as unknown as GameContext;
const vehicles = await createVehicles(ctx, async () => {});

const rival = (model: VehicleModelId): RivalState =>
  createRivalState(0, { name: model, kind: 'remote', style: { pace: 0, caution: 0, skill: 0 }, config: defaultVehicleConfig(model) });
const frame = (...rivals: RivalState[]) => vehicles.update({ sim: { player: drive.sim.player, traffic: [], rivals }, alpha: 1, time: 1, dt: 0 } as unknown as FrameInfo);
const built = (model: VehicleModelId) => scene.getObjectByName(`rivals-${model}-mid-body`) !== undefined;

describe('the queue of cars', () => {
  it('unpacks those of a field when asked, without a frame', async () => {
    expect(built('hatch')).toBe(false);
    expect(await vehicles.ready([rival('hatch')])).toBe(true);
    expect(built('hatch')).toBe(true);
    expect(await vehicles.ready([rival('hatch')])).toBe(false);
  });

  it('stops waiting for a car that fails, and for that one only', async () => {
    frame(rival('muscle'));
    expect(vehicles.loading).toBe(true);
    await vehicles.ready();
    frame(rival('muscle'));
    expect(vehicles.loading).toBe(false);
    // So that the next visit downloads the files again.
    expect(forgotten).toEqual(['nsr-files']);
    frame(rival('muscle'), rival('gt'));
    expect(vehicles.loading).toBe(true);
    await vehicles.ready();
    frame(rival('muscle'), rival('gt'));
    expect(vehicles.loading).toBe(false);
  });

  it('unpacks all the rest at once when nothing is to wait, as for the benchmark', async () => {
    await vehicles.unpackRest(async () => {});
    expect((['h7', 'hatch', 'rally', 'gt', 'hyper'] as const).every(built)).toBe(true);
  });
});
