/** The lighter shape that the player's car is drawn with while driving (lightShapes.ts) has to show every choice of looks. */
import { Box3, Color, Mesh, MeshBasicMaterial, PerspectiveCamera, Vector3, type BufferGeometry, type IUniform } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { LAYER } from '../../src/core/stages';
import type { GameContext, PlayerState, SurfaceExtension } from '../../src/core/types';
import { defaultVehicleConfig, RIDE_DROP, spoilersFor, VEHICLE_MODELS, type VehicleConfig, type VehicleModelId } from '../../src/core/vehicleConfig';
import { PLAYER_ATTACH } from '../../src/core/vehicleSpecs';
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

const { createHero } = await import('../../src/vehicles/hero');
await allCars();

const INTACT = [0, 0, 0, 0, 0, 0];
const WRECKED = [1, 1, 1, 1, 1, 1];
const BARE_ONES = VEHICLE_MODELS.filter((model) => spoilersFor(model).some(({ id }) => id === 'none'));

const view = (x: number, y: number, z: number) => {
  const camera = new PerspectiveCamera(62, 16 / 9, 0.06, 1000);
  camera.position.set(x, y, z);
  camera.updateMatrixWorld();
  return camera;
};
/** About where the chase camera and the far one stand: the whole car is in view. */
const CHASE = view(0, 2.3, 7);
const FAR = view(0, 3, 10);

interface Drawn {
  readonly mesh: Mesh;
  readonly start: number;
  readonly count: number;
}

/** One hero for the whole file: it takes its meshes out of the loaded models, which a second one would miss. */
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
  const hero = createHero(ctx);
  let model: VehicleModelId = 'h7';
  const choose = (next: VehicleModelId, change: (config: VehicleConfig) => void = () => {}) => {
    model = next;
    const config = defaultVehicleConfig(model);
    change(config);
    hero.applyConfig(config);
  };
  /** One picture from `camera`: what every mesh of the full car asks the graphics card to draw. */
  const picture = (camera = CHASE, driving = true, hits = INTACT): Drawn[] => {
    hero.update({ ...(drive.sim.player as PlayerState), hits, pitch: 0, roll: 0, bob: 0 }, 0, 0, 0, 100, 1, 1, driving);
    hero.group.updateMatrixWorld(true);
    const out: Drawn[] = [];
    hero.group.getObjectByName(`car-${model}`)!.traverseVisible((node) => {
      if (!(node instanceof Mesh) || node.layers.mask !== 1 << LAYER.DETAIL_NO_REFLECT) return;
      const { geometry } = node;
      const material = node.material as MeshBasicMaterial;
      node.onBeforeRender(null as never, null as never, camera, geometry, material, null as never);
      const { start } = geometry.drawRange;
      const count = Math.max(0, Math.min(geometry.drawRange.count, geometry.index!.count - start));
      node.onAfterRender(null as never, null as never, camera, geometry, material, null as never);
      if (count > 0) out.push({ mesh: node, start, count });
    });
    return out;
  };
  return { hero, choose, picture, bus: drive.bus };
}

const { hero, choose, picture, bus } = setUp();

const triangles = (drawn: readonly Drawn[]) => drawn.reduce((sum, { count }) => sum + count / 3, 0);

/** The box around every corner that is drawn, of the wheels or of the rest, from where the car stands. */
function bounds(drawn: readonly Drawn[], wheels: boolean): Box3 {
  const out = new Box3();
  const at = new Vector3();
  for (const { mesh, start, count } of drawn) {
    let turns = false;
    mesh.traverseAncestors((node) => (turns ||= node.children.some((child) => /^(rims|tyres)_/.test(child.name))));
    if (turns !== wheels) continue;
    const position = mesh.geometry.getAttribute('position');
    for (let i = start; i < start + count; i++) out.expandByPoint(at.fromBufferAttribute(position, mesh.geometry.index!.getX(i)).applyMatrix4(mesh.matrixWorld));
  }
  return out;
}

/** The spoiler's own triangles, the model's or the light list's. */
function ofSpoiler(model: VehicleModelId, list: 'model' | 'light'): number {
  let sum = 0;
  hero.group.getObjectByName(`car-${model}`)!.traverse((node) => {
    if (!(node instanceof Mesh) || node.layers.mask !== 1 << LAYER.DETAIL_NO_REFLECT || !/^(decal_)?spoiler_stock/.test(node.name)) return;
    const { userData, drawRange } = node.geometry as BufferGeometry;
    // Lettering has no light list: its two triangles are drawn as they are.
    sum += (list === 'light' && userData['light'] ? (userData['light'] as number[])[1]! : drawRange.count) / 3;
  });
  return sum;
}

describe.each(BARE_ONES)('the %s without its spoiler', (model) => {
  it('is drawn without it from behind, on pause, damaged, repaired and in a second race', () => {
    choose(model);
    const measure = () => ({ behind: triangles(picture()), far: triangles(picture(FAR)), paused: triangles(picture(CHASE, false)), hit: triangles(picture(CHASE, true, WRECKED)) });
    const whole = measure();
    picture();
    const light = ofSpoiler(model, 'light');
    const full = ofSpoiler(model, 'model');
    expect(light).toBeGreaterThan(0);
    expect(light).toBeLessThan(full);

    choose(model, (config) => (config.parts.spoiler = 'none'));
    expect(triangles(picture())).toBe(whole.behind - light);
    expect(triangles(picture(FAR))).toBe(whole.far - light);
    expect(triangles(picture(CHASE, false))).toBe(whole.paused - full);
    // Nothing of it comes back to hang loose. What is split for dents counts for more than its light list.
    const hit = triangles(picture(CHASE, true, WRECKED));
    expect(whole.hit - hit).toBeGreaterThanOrEqual(light);
    expect(triangles(picture())).toBe(whole.behind - light);
    bus.emit('game:reset', { seed: 1 });
    expect(triangles(picture())).toBe(whole.behind - light);
    expect(triangles(picture(CHASE, true, WRECKED))).toBe(hit);

    choose(model);
    expect(measure()).toEqual(whole);
  });
});

describe.each(VEHICLE_MODELS)('the %s with other looks, driven', (model) => {
  it('sits as low or as high as chosen, on wheels that stay on the road', () => {
    choose(model);
    const factory = picture();
    const count = triangles(factory);
    const body = bounds(factory, false);
    const wheels = bounds(factory, true);
    expect(count).toBeLessThan(0.75 * triangles(picture(CHASE, false)));
    for (const ride of ['lowest', 'high'] as const) {
      choose(model, (config) => (config.parts.ride = ride));
      const drawn = picture();
      // Still the light shape, lowered as a whole. The mud flaps stay where they are when the body goes down.
      expect(triangles(drawn)).toBe(count);
      expect(bounds(drawn, false).max.y).toBeCloseTo(body.max.y - RIDE_DROP[ride], 3);
      expect(bounds(drawn, true).min.y).toBeCloseTo(wheels.min.y, 3);
      expect(bounds(drawn, true).max.y).toBeCloseTo(wheels.max.y, 3);
    }
  });

  it('is drawn with the materials of the full car, which hold the chosen colours', () => {
    choose(model);
    const before = picture().map(({ mesh }) => [mesh, mesh.geometry, mesh.material]);
    choose(model, (config) => Object.assign(config, { glass: '#2a62c0', head: '#ffc21a', glow: '#14c8ff', interior: { dash: '#e0d6bd', leather: '#b98a54', belt: '#23804a' } }));
    const behind = picture();
    // No shape is made or sent anew for a colour.
    expect(behind.map(({ mesh }) => [mesh, mesh.geometry, mesh.material])).toEqual(before);
    const full = picture(CHASE, false);
    for (const { mesh } of behind) expect(full.find((other) => other.mesh === mesh)!.mesh.material).toBe(mesh.material);
    const uniforms = (material: MeshBasicMaterial) => {
      const shader = { uniforms: {} as Record<string, IUniform>, vertexShader: '', fragmentShader: '' };
      (material.userData['extension'] as SurfaceExtension | undefined)?.patch(shader as never);
      return shader.uniforms;
    };
    const materials = behind.map(({ mesh }) => mesh.material as MeshBasicMaterial);
    const paint = materials.find((material) => 'uZoneColor' in uniforms(material))!;
    const zones = (uniforms(paint)['uZoneColor']!.value as Color[]).map((color) => `#${color.getHexString()}`);
    expect(zones).toEqual(expect.arrayContaining(['#ffc21a', '#14c8ff', '#e0d6bd', '#b98a54', '#23804a']));
    expect(materials.map((material) => `#${material.color.getHexString()}`)).toContain('#2a62c0');
    expect(hero.pool.uGlow.value.getHexString()).toBe('14c8ff');
  });

  it('is drawn in full from the driver’s seat, at whatever height', () => {
    for (const ride of ['stock', 'lowest', 'high'] as const) {
      choose(model, (config) => (config.parts.ride = ride));
      const [x, y, z] = PLAYER_ATTACH[model].cockpit;
      const drawn = picture(view(x, y - RIDE_DROP[ride], z));
      expect(drawn.length).toBeGreaterThan(0);
      for (const { mesh, start } of drawn) {
        const light = mesh.geometry.userData['light'] as number[] | undefined;
        if (light) expect(start).toBeLessThan(light[0]!);
      }
    }
  });
});
