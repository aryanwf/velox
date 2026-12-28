import { DoubleSide, Mesh, MeshBasicMaterial, Raycaster, Vector3, type BufferGeometry } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { defaultVehicleConfig, FACTORY_RIMS, FACTORY_WHEEL_COLORS, PART_CATALOG, rimsFor, VEHICLE_MODELS } from '../../src/core/vehicleConfig';
import { allCars } from './carFiles';

vi.mock('three/examples/jsm/loaders/GLTFLoader.js', async () => (await import('./carFiles')).loaderFromDisk());

const { CAR_MODELS, fitCar } = await import('../../src/vehicles/carModels');
await allCars();
const { paintZones } = await import('../../src/vehicles/heroMaterial');
const { createWheelShapes, factoryWheels, largerBy, wheelSize } = await import('../../src/vehicles/wheelShapes');

const shapes = createWheelShapes(CAR_MODELS);
const LEVELS = ['', 'mid_', 'far_'] as const;
const ENDS = ['F', 'R'] as const;

/** Furthest and nearest distance from the axle, and the furthest along it. */
function reach(geometry: BufferGeometry) {
  const at = geometry.getAttribute('position');
  let [inner, outer, width] = [Infinity, 0, 0];
  for (let i = 0; i < at.count; i++) {
    const r = Math.hypot(at.getY(i), at.getZ(i));
    inner = Math.min(inner, r);
    outer = Math.max(outer, r);
    width = Math.max(width, Math.abs(at.getX(i)));
  }
  return { inner, outer, width };
}

const layout = (geometry: BufferGeometry) =>
  Object.entries(geometry.attributes).map(([name, a]) => `${name} ${a.itemSize} ${a.array.constructor.name} ${a.normalized} ${'data' in a}`);

describe.each(VEHICLE_MODELS)('the wheels of the %s', (model) => {
  const own = factoryWheels(model);

  it('knows the size of its wheels as the files have them', () => {
    for (const end of ENDS) {
      const { radius, width, rim } = wheelSize(model, end);
      const tyre = reach(shapes.get(model, '', 'tyres', end, own)!);
      expect(tyre.outer).toBeCloseTo(radius, 2);
      expect(tyre.width).toBeCloseTo(width / 2, 2);
      expect(tyre.inner).toBeCloseTo(rim - 0.004, 3);
    }
  });

  it('is offered six rim designs, its own first', () => {
    const offered = rimsFor(model).map((o) => o.id);
    expect(offered).toHaveLength(6);
    expect(offered[0]).toBe('stock');
    expect(offered).not.toContain(FACTORY_RIMS[model]);
    expect(shapes.get(model, '', 'rims', 'F', { ...own, rims: FACTORY_RIMS[model] })).toBe(shapes.get(model, '', 'rims', 'F', own));
  });

  it.each(PART_CATALOG.rimSize.map((o) => o.id))('keeps every design and tyre within the wheel, size %s', (size) => {
    for (const level of LEVELS) {
      for (const end of ENDS) {
        const { radius, width, rim } = wheelSize(model, end);
        const grow = size === 'large' ? largerBy(model, end) : 0;
        const factoryRim = shapes.get(model, level, 'rims', end, own)!;
        const factoryTyre = reach(shapes.get(model, level, 'tyres', end, own)!);
        for (const { id } of PART_CATALOG.tyres) {
          const shape = shapes.get(model, level, 'tyres', end, { ...own, tyres: id, size })!;
          const tyre = reach(shape);
          expect(tyre.outer).toBeCloseTo(reach(shapes.get(model, level, 'tyres', end, { ...own, tyres: id })!).outer, 6);
          expect(tyre.outer).toBeLessThan(radius + 0.006);
          expect(tyre.width).toBeLessThanOrEqual(width / 2 + 0.004);
          expect(tyre.inner).toBeCloseTo(factoryTyre.inner + grow, 2);
          expect(layout(shape)).toEqual(layout(shapes.get(model, level, 'tyres', end, own)!));
        }
        for (const { id } of rimsFor(model)) {
          const shape = shapes.get(model, level, 'rims', end, { ...own, rims: id, size })!;
          const { outer, width: across } = reach(shape);
          // The lip of the barrel reaches a little over the radius of the rim, inside the tyre; more in the light copies.
          expect(outer).toBeGreaterThan(rim + grow - 0.01);
          expect(outer).toBeLessThan(rim + grow + 0.016);
          expect(across).toBeLessThanOrEqual(width / 2 + 0.004);
          expect(layout(shape)).toEqual(layout(factoryRim));
          expect(shape.index!.count).toBeGreaterThan(0);
          for (let i = 0; i < shape.getAttribute('normal').count; i += 97) {
            const n = shape.getAttribute('normal');
            expect(Math.hypot(n.getX(i), n.getY(i), n.getZ(i))).toBeCloseTo(1, 2);
          }
        }
      }
    }
  });
});

it.each(VEHICLE_MODELS)('hides the brake pistons of the %s behind the blades of the deep dish', (model) => {
  const material = new MeshBasicMaterial({ side: DoubleSide });
  const ray = new Raycaster();
  const inwards = new Vector3(-1, 0, 0);
  const points = (name: string) => {
    const at = (CAR_MODELS[model]!.children.find((node) => node.name === name) as Mesh).geometry.getAttribute('position');
    return Array.from({ length: at.count }, (_, i) => ({ x: at.getX(i), r: Math.hypot(at.getY(i), at.getZ(i)) }));
  };
  // The lightest copy has no caliper to show through.
  expect(CAR_MODELS[model]!.children.some((node) => node.name.startsWith('far_caliper'))).toBe(false);
  for (const end of ENDS) {
    // The furthest the caliper comes out, and how far from the axle it does so.
    const caliper = [...points(`caliper_${end}`), ...points(`mid_caliper_${end}`)];
    const tip = Math.max(...caliper.map((p) => p.x));
    const radii = caliper.filter((p) => p.x > tip - 0.0005).map((p) => p.r);
    const [from, to] = [Math.min(...radii), Math.max(...radii)];
    for (const level of ['', 'mid_'] as const) {
      for (const { id: size } of PART_CATALOG.rimSize) {
        const rim = new Mesh(shapes.get(model, level, 'rims', end, { ...factoryWheels(model), rims: 'dish', size })!, material);
        let [covered, showing] = [0, 0];
        // One fifth of a turn, which is all there is to see of five blades.
        for (let turn = 0; turn < 24; turn++) {
          for (let k = 0; k <= 4; k++) {
            const [angle, r] = [(turn / 24) * ((Math.PI * 2) / 5), from + ((to - from) * k) / 4];
            ray.set(new Vector3(1, r * Math.cos(angle), r * Math.sin(angle)), inwards);
            const hit = ray.intersectObject(rim)[0];
            if (!hit) continue;
            covered++;
            if (hit.point.x <= tip) showing++;
          }
        }
        expect(covered).toBeGreaterThan(0);
        // The light copy's blades have thinned edges, where a sliver may be left.
        expect(showing / covered, `${end} ${level} ${size}`).toBeLessThanOrEqual(level === '' ? 0 : 0.05);
      }
    }
    // Hub and blades come out by less than they are thick, so they still meet; barrel, lip and dish stay.
    const own = (CAR_MODELS[model]!.children.find((node) => node.name === `rims_dish_${end}`) as Mesh).geometry.getAttribute('position');
    const made = shapes.get(model, '', 'rims', end, { ...factoryWheels(model), rims: 'dish' })!.getAttribute('position');
    const { rim } = wheelSize(model, end);
    for (let i = 0; i < own.count; i++) {
      const moved = made.getX(i) - own.getX(i);
      expect(moved).toBeGreaterThanOrEqual(0);
      expect(moved).toBeLessThan(0.02);
      if (Math.hypot(own.getY(i), own.getZ(i)) > rim - 0.02) expect(moved).toBe(0);
    }
  }
});

it('draws the player’s car in as many pieces whatever wheels it is on, and frees what it takes off', () => {
  const material = new MeshBasicMaterial();
  const car = fitCar('muscle', { body: material, decals: material, glass: material });
  /** Meshes shown on the four corners: the hubs, with the calipers and all that turns. */
  const drawn = () => {
    const hubs = new Set(car.group.getObjectsByProperty('name', 'rims_F').concat(car.group.getObjectsByProperty('name', 'rims_R')).map((mesh) => mesh.parent!.parent!));
    let count = 0;
    hubs.forEach((hub) => hub.traverse((node) => node instanceof Mesh && node.visible && count++));
    return count;
  };
  const config = defaultVehicleConfig('muscle');
  car.choose(config);
  // Rim, tyre, disc and caliper on each corner, and all but the caliper again for the mirror.
  const sold = drawn();
  expect(sold).toBe(4 * 7);
  const rims = car.group.getObjectsByProperty('name', 'rims_F') as Mesh[];
  expect(rims).toHaveLength(2);
  // As sold, it is the very shape of the file.
  expect(rims[0]!.geometry).toBe((CAR_MODELS.muscle!.children.find((node) => node.name === 'rims_stock_F') as Mesh).geometry);
  const before = rims[0]!.geometry;
  const freed = vi.fn();
  before.addEventListener('dispose', freed);
  car.choose({ ...config, parts: { ...config.parts, rims: 'star', rimSize: 'large', tyres: 'slick' } });
  expect(drawn()).toBe(sold);
  expect(rims[0]!.geometry).not.toBe(before);
  expect(rims[1]!.geometry).toBe(rims[0]!.geometry);
  expect(freed).toHaveBeenCalled();
  car.choose(config);
  expect(rims[0]!.geometry).toBe(before);
});

it('paints rims and calipers as chosen, and leaves them as sold otherwise', () => {
  const colours = (config = defaultVehicleConfig('gt')) => {
    const out: { color: string; surface: number[] }[] = [];
    paintZones(config, (zone, color, surface) => (out[zone] = { color: `#${color.getHexString()}`, surface: [...surface] }));
    return out;
  };
  const sold = colours();
  const config = defaultVehicleConfig('gt');
  config.wheelPaint = { rim: { color: '#b8913f', finish: 'pearl' }, caliper: '#24407a' };
  const painted = colours(config);
  const changed = painted.flatMap((zone, i) => (JSON.stringify(zone) === JSON.stringify(sold[i]) ? [] : [i]));
  expect(changed.map((i) => [sold[i]!.color, painted[i]!.color])).toEqual([
    [FACTORY_WHEEL_COLORS.caliper, '#24407a'],
    [FACTORY_WHEEL_COLORS.rim, '#b8913f'],
  ]);
});
