import { Mesh, MeshBasicMaterial } from 'three';
import { describe, expect, it, vi } from 'vitest';
import {
  defaultVehicleConfig, KIT_DESIGNS, KIT_SLOTS, kitFor, parseVehicleConfig, PART_CATALOG, RIDE_DROP, VEHICLE_MODELS,
  type KitDesign, type KitSlot, type VehicleConfig, type VehicleModelId,
} from '../../src/core/vehicleConfig';
import { PLAYER_SPECS } from '../../src/core/vehicleSpecs';
import { allCars } from './carFiles';
import { along, openEdges, points, triangles, type Triangle } from './shapes';

vi.mock('three/examples/jsm/loaders/GLTFLoader.js', async () => (await import('./carFiles')).loaderFromDisk());

const { CAR_MODELS, fitCar } = await import('../../src/vehicles/carModels');
await allCars();
const { LONGEST_EDGE, readyForDents } = await import('../../src/vehicles/damage');
const { plain } = await import('../../src/vehicles/plainGeometry');
const { kitShape, noseAt, SPLITTER } = await import('../../src/vehicles/bodyKit');
const { NOSES, SILLS, TAILS, TAIL_X } = await import('../../src/vehicles/bodyKitFits');
const { BLACK_ZONE, KIT_ZONE } = await import('../../src/vehicles/heroMaterial');

/** The painted body of a car as triangles. Read before any test takes the models apart. */
const bodies = Object.fromEntries(VEHICLE_MODELS.map((id) => {
  const out: Triangle[] = [];
  for (const node of CAR_MODELS[id]!.children) {
    if (!(node instanceof Mesh) || /^(mid|far|decal)_|rims|tyres|disc|caliper|flap|steering|spoiler|glass|_(mesh|dish|scoop|vented)$/.test(node.name)) continue;
    out.push(...triangles(plain(node)));
  }
  return [id, out];
})) as unknown as Record<VehicleModelId, Triangle[]>;

const lowest = (values: readonly number[]) => values.reduce((a, b) => Math.min(a, b), Infinity);
const highest = (values: readonly number[]) => values.reduce((a, b) => Math.max(a, b), -Infinity);

const slotOf = (design: KitDesign): KitSlot => KIT_SLOTS.find((slot) => PART_CATALOG[slot].some(({ id }) => id === design))!;
const fitted = VEHICLE_MODELS.flatMap((id) => KIT_SLOTS.flatMap((slot) => kitFor(id, slot).flatMap(({ id: design }) => KIT_DESIGNS.filter((d) => d === design).map((d) => [id, d] as const))));

describe.each(fitted)('%s with %s', (id, design) => {
  const full = kitShape(id, design, '');

  it('is closed, painted as the kit or black, and light', () => {
    for (const level of ['', 'mid_', 'far_'] as const) {
      const shape = kitShape(id, design, level);
      for (const name of ['position', 'normal', 'uv', 'uv1', 'uv2']) expect(shape.getAttribute(name).count).toBe(shape.getAttribute('position').count);
      expect([...shape.getAttribute('position').array].every(Number.isFinite)).toBe(true);
      expect(openEdges(shape), level).toBe(0);
    }
    expect(full.index!.count / 3).toBeLessThan(3000);
    expect(kitShape(id, design, 'far_').index!.count / 3).toBeLessThan(400);
    for (const { zone } of points(full)) expect([KIT_ZONE, BLACK_ZONE]).toContain(zone);
  });

  it('stays clear of the wheels and of the road, slammed too', () => {
    const { width, length, wheels } = PLAYER_SPECS[id];
    for (const p of points(full)) {
      expect(p.y - RIDE_DROP.lowest).toBeGreaterThan(0.03);
      expect(Math.abs(p.x)).toBeLessThan(width / 2 + 0.013);
      // No further than the factory's splitter of the h7 and a hand on.
      expect(Math.abs(p.z)).toBeLessThan(length / 2 + 0.14);
      // What a tyre sweeps when it steers.
      for (const wheel of wheels) {
        const [x, , z] = wheel.position;
        expect(Math.hypot(p.x - x, p.z - z), `${p.x.toFixed(2)} ${p.z.toFixed(2)}`).toBeGreaterThan(Math.hypot(wheel.radius, wheel.width / 2));
      }
    }
  });

  it('meets the body: nothing floats', () => {
    const body = bodies[id];
    const own = triangles(full);
    if (design === 'lip' || design === 'splitter') {
      const nose = noseAt(id);
      const { half } = NOSES[id];
      for (let x = -half + 0.1; x <= half - 0.1; x += 0.06) {
        const [ahead] = nose(x);
        // Somewhere behind its front the bumper comes down to the top of the part, or into it.
        const gaps = [0.02, 0.04, 0.06, 0.08].map((back) => lowest(along(body, 1, x, -(ahead - back))) - highest(along(own, 1, x, -(ahead - back))));
        expect(lowest(gaps), `x ${x.toFixed(2)}`).toBeLessThan(0.004);
        // And it comes out ahead of the nose.
        expect(lowest(along(own, 1, x, -(ahead + (design === 'splitter' ? SPLITTER.ahead - 0.02 : 0.012)))), `x ${x.toFixed(2)}`).toBeLessThan(Infinity);
      }
      if (design === 'splitter') {
        const { stay } = NOSES[id];
        const [, under] = nose(stay.x);
        for (const side of [-1, 1]) {
          const face = -lowest(along(body, 2, side * stay.x, under + stay.rise));
          expect(Math.abs(face - stay.ahead)).toBeLessThan(0.012);
        }
      }
    } else if (design === 'blade' || design === 'deep') {
      const { z: [front, rear], out, up, under } = SILLS[id];
      for (let k = 0; k < out.length; k++) {
        const z = front + ((rear - front) * k) / (out.length - 1);
        const at = Math.min(rear - 0.005, Math.max(front + 0.005, z));
        for (const side of [-1, 1]) {
          // The top of the part is at or in the underside of the sill.
          expect(lowest(along(body, 1, side * (out[k]! - 0.05), at)) - (under + 0.006), `z ${at.toFixed(2)}`).toBeLessThan(0.004);
          // The upper edge of a deep skirt is inside the sill.
          if (design === 'deep') expect(highest(along(body, 0, under + 0.066, at).map((x) => x * side)), `z ${at.toFixed(2)}`).toBeGreaterThan(up[k]! - 0.012);
        }
      }
    } else {
      const { floor: [start, floor], edge, lip } = TAILS[id]!;
      // It starts at the floor and ends at the lower edge of the bumper.
      for (const x of [-0.2, 0.2]) expect(lowest(along(body, 1, x, start)) - (floor + 0.008)).toBeLessThan(0.004);
      TAIL_X.forEach((x, i) => {
        const near = body.some((t) => [0, 3, 6].some((k) => Math.abs(Math.abs(t[k]!) - x) < 0.12 && Math.abs(t[k + 1]! - lip) < 0.025 && Math.abs(t[k + 2]! - edge[i]!) < 0.03));
        expect(near, `x ${x}`).toBe(true);
      });
    }
  });
});

it('offers what is fitted, and falls back to the factory otherwise', () => {
  const offered = (model: VehicleModelId) => KIT_SLOTS.flatMap((slot) => kitFor(model, slot).map(({ id }) => id).filter((id) => id !== 'stock'));
  expect(offered('h7')).toEqual(['splitter', 'blade', 'deep']);
  expect(offered('hyper')).toEqual(['splitter', 'blade', 'deep']);
  expect(offered('muscle')).toEqual(['lip', 'splitter', 'blade', 'deep']);
  for (const model of ['hatch', 'rally', 'gt'] as const) expect(offered(model)).toEqual(['lip', 'splitter', 'blade', 'deep', 'race']);
  expect(parseVehicleConfig({ model: 'h7', parts: { frontBumper: 'lip', rearBumper: 'race', sideSkirts: 'deep' } }).parts).toMatchObject({ frontBumper: 'stock', rearBumper: 'stock', sideSkirts: 'deep' });
  // Names that were never offered.
  expect(parseVehicleConfig({ parts: { frontBumper: 'ram', sideSkirts: 'armored', rearBumper: 'street' } })).toEqual(defaultVehicleConfig());
  expect(parseVehicleConfig({ kitFinish: 'carbon' }).kitFinish).toBe('carbon');
  expect(parseVehicleConfig({ kitFinish: 'chrome' }).kitFinish).toBe('black');
  // A save from before the kit.
  const { kitFinish: _, ...old } = defaultVehicleConfig('gt');
  expect(parseVehicleConfig(old)).toEqual(defaultVehicleConfig('gt'));
});

it.each(VEHICLE_MODELS)('the %s wears the kit beside its own parts, through damage and repair', (model) => {
  const materials = { body: new MeshBasicMaterial(), decals: new MeshBasicMaterial(), glass: new MeshBasicMaterial() };
  const car = fitCar(model, materials);
  // As the game readies a car.
  car.lighten();
  readyForDents(car.group.children, car.spec, LONGEST_EDGE.near);
  car.merge();
  const drawn = (): number => {
    let sum = 0;
    car.group.traverseVisible((node) => {
      const geometry = (node as Mesh).geometry;
      if (geometry?.index) sum += Math.min(geometry.index.count, geometry.drawRange.count) / 3;
    });
    return sum;
  };
  const draws = (): number => {
    let sum = 0;
    car.group.traverseVisible((node) => {
      if ((node as Mesh).geometry?.index?.count) sum++;
    });
    return sum;
  };
  const stock = defaultVehicleConfig(model);
  car.choose(stock);
  const whole = drawn();
  const pieces = draws();
  const config: VehicleConfig = structuredClone(stock);
  const designs: KitDesign[] = [];
  for (const slot of KIT_SLOTS) {
    const design = KIT_DESIGNS.find((d) => d === kitFor(model, slot).at(-1)!.id);
    if (!design) continue;
    (config.parts as Record<KitSlot, string>)[slot] = design;
    designs.push(design);
  }
  car.choose(config);
  const added = designs.reduce((sum, design) => sum + (['', 'far_'] as const).reduce((n, level) => n + kitShape(model, design, level).index!.count / 3, 0), 0);
  expect(drawn()).toBe(whole + added);
  // Drawn with what each hangs beside.
  expect(draws()).toBe(pieces);
  const built = (slot: KitSlot) => car.group.getObjectByName(`${slot}_kit`) as Mesh;
  // Hit everywhere: what is on a bumper comes off with it, the skirts stay.
  car.loosen([1, 1, 1, 1, 1, 1], 30, 4);
  for (const design of designs) {
    const slot = slotOf(design);
    expect(built(slot).userData['loose'] ?? false, design).toBe(slot !== 'sideSkirts');
    expect(built(slot).visible).toBe(true);
  }
  car.loosen([0, 0, 0, 0, 0, 0], 30, 4);
  for (const design of designs) expect(built(slotOf(design)).userData['loose'] ?? false).toBe(false);
  expect(drawn()).toBe(whole + added);
  car.choose(stock);
  expect(drawn()).toBe(whole);
  expect(draws()).toBe(pieces);
  for (const slot of KIT_SLOTS) expect(built(slot).visible).toBe(false);
});
