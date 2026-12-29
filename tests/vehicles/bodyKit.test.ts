import { Mesh, MeshBasicMaterial } from 'three';
import { describe, expect, it, vi } from 'vitest';
import {
  defaultVehicleConfig, KIT_DESIGNS, KIT_SLOTS, kitFor, parseVehicleConfig, PART_CATALOG, RIDE_DROP, VEHICLE_MODELS,
  type KitDesign, type KitSlot, type VehicleConfig, type VehicleModelId,
} from '../../src/core/vehicleConfig';
import { PLAYER_SPECS } from '../../src/core/vehicleSpecs';
import { allCars } from './carFiles';
import { along, crossings, normal, openEdges, points, triangles, type Triangle } from './shapes';

vi.mock('three/examples/jsm/loaders/GLTFLoader.js', async () => (await import('./carFiles')).loaderFromDisk());

const { CAR_MODELS, fitCar } = await import('../../src/vehicles/carModels');
await allCars();
const { LONGEST_EDGE, readyForDents } = await import('../../src/vehicles/damage');
const { plain } = await import('../../src/vehicles/plainGeometry');
const { kitShape, noseAt, SPLITTER } = await import('../../src/vehicles/bodyKit');
const { NOSES, SILLS } = await import('../../src/vehicles/bodyKitFits');
const { BLACK_ZONE, KIT_ZONE, ZONES } = await import('../../src/vehicles/heroMaterial');

/** The body of a car as triangles. Read before any test takes the models apart. */
const bodies = {} as Record<VehicleModelId, Triangle[]>;
/** The same apart: bare metal and straps, and everything else. */
const hardware = {} as Record<VehicleModelId, Triangle[]>;
const skins = {} as Record<VehicleModelId, Triangle[]>;
// Guard plates and hooks come out of the files as rubber, the tow straps as the second accent.
const SMALL = (['steel', 'rubber', 'belt', 'accent2'] as const).map((name) => ZONES.indexOf(name));
for (const id of VEHICLE_MODELS) {
  [bodies[id], hardware[id], skins[id]] = [[], [], []];
  for (const node of CAR_MODELS[id]!.children) {
    if (!(node instanceof Mesh) || /^(mid|far|decal)_|rims|tyres|disc|caliper|flap|steering|spoiler|glass|_(mesh|dish|scoop|vented)$/.test(node.name)) continue;
    const geometry = plain(node);
    const zone = geometry.getAttribute('uv1');
    triangles(geometry).forEach((t, i) => {
      bodies[id].push(t);
      (SMALL.includes(Math.round(zone.getX(geometry.index!.getX(i * 3)) * 32)) ? hardware : skins)[id].push(t);
    });
  }
}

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

  it('has no factory part coming through it', () => {
    const index = full.index!;
    const zone = full.getAttribute('uv1');
    const front = design === 'lip' || design === 'splitter';
    // All of a lip, its black foot too; of the others not the black stays, fins and fences.
    const own = triangles(full);
    // Where two solids of a design meet, as a lip and its black foot, neither face is seen: one that looks down or up with
    // more of the design right beyond it.
    const inside = (t: Triangle) => {
      const [, up] = normal(t);
      const [x, y, z] = [0, 1, 2].map((k) => (t[k]! + t[3 + k]! + t[6 + k]!) / 3) as [number, number, number];
      if (Math.abs(up) <= 0.3) return false;
      const found = along(own, 1, x, z);
      return up < 0 ? lowest(found) < y - 0.001 : highest(found) > y + 0.001;
    };
    const painted = own.filter((t, i) => (design === 'lip' || Math.round(zone.getX(index.getX(i * 3)) * 32) === KIT_ZONE) && !inside(t));
    /** The faces that look down, and below the bumper ahead: what comes out of one of these has gone right through. */
    const seen = painted.filter((t) => {
      const [x, y, z] = normal(t);
      const at = (k: number) => (t[k]! + t[3 + k]! + t[6 + k]!) / 3;
      if (front) {
        // At its ends it goes into the bumper on purpose.
        const { half } = NOSES[id]![design]!;
        return Math.abs(at(0)) < half - 0.1 && (y < -0.3 || (z < -0.5 && at(1) < noseAt(id)(at(0))[1] - 0.006));
      }
      // A skirt fades into the sill at its ends.
      const { z: [from, to] } = SILLS[id];
      return at(2) > from + 0.2 && at(2) < to - 0.2 && (y < -0.3 || (x * t[0]! > 0 && Math.abs(x) > 0.5));
    });
    // Hooks, straps and guard plates must not show through anywhere but at the back.
    const unseen = painted.filter((t) => normal(t)[2] <= 0.5);
    const through = [...crossings(skins[id], seen), ...(front ? crossings(hardware[id], unseen) : [])];
    expect(through.slice(0, 4).map((p) => p.map((v) => v.toFixed(3)).join(' ')), `${through.length} places`).toEqual([]);
  });

  it('has no hook or guard plate standing out ahead of it', () => {
    if (design !== 'lip' && design !== 'splitter') return;
    const own = triangles(full);
    const out: string[] = [];
    for (const t of hardware[id]) {
      // Its corners and the middles of its edges.
      for (const [a, b] of [[0, 0], [1, 1], [2, 2], [0, 1], [1, 2], [2, 0]] as const) {
        const [x, y, z] = [0, 1, 2].map((k) => (t[a * 3 + k]! + t[b * 3 + k]!) / 2) as [number, number, number];
        const front = lowest(along(own, 2, x, y));
        // What is well clear ahead, as a tow strap over the lip, has nothing of the part under it.
        if (Number.isFinite(front) && z < front - 0.001) out.push(`${x.toFixed(3)} ${y.toFixed(3)} ${z.toFixed(3)}`);
      }
    }
    expect(out.slice(0, 4), `${out.length} places`).toEqual([]);
  });

  it('meets the body: nothing floats', () => {
    const body = bodies[id];
    const own = triangles(full);
    if (design === 'lip' || design === 'splitter') {
      const nose = noseAt(id);
      const { half } = NOSES[id]![design]!;
      if (design === 'lip') {
        // Its ends go into the bumper and leave no ledge.
        const { up } = NOSES[id]!.lip!;
        for (const x of [-half + 0.01, half - 0.01]) {
          const [, under] = nose(x);
          const face = Math.max(...Array.from({ length: 12 }, (_, i) => -lowest(along(body, 2, x, under + (up * i) / 11 - 0.004))));
          const front = Math.max(...Array.from({ length: 20 }, (_, i) => -lowest(along(own, 2, x, under - 0.05 + i * 0.005))).filter(Number.isFinite));
          expect(front, `x ${x.toFixed(2)}`).toBeLessThan(face + 0.012);
        }
      }
      for (let x = -half + 0.14; x <= half - 0.14; x += 0.06) {
        const [ahead] = nose(x);
        // Somewhere behind its front the bumper comes down to the top of the part, or into it.
        const gaps = [0.02, 0.04, 0.06, 0.08].map((back) => lowest(along(body, 1, x, -(ahead - back))) - highest(along(own, 1, x, -(ahead - back))));
        expect(lowest(gaps), `x ${x.toFixed(2)}`).toBeLessThan(0.004);
        // And it comes out ahead of the nose.
        expect(lowest(along(own, 1, x, -(ahead + (design === 'splitter' ? SPLITTER.ahead - 0.02 : NOSES[id]!.lip!.out * 0.6)))), `x ${x.toFixed(2)}`).toBeLessThan(Infinity);
      }
      if (design === 'splitter') {
        const { stay } = NOSES[id]!.splitter!;
        const [, under] = nose(stay.x);
        for (const side of [-1, 1]) {
          const face = -lowest(along(body, 2, side * stay.x, under + stay.rise));
          expect(Math.abs(face - stay.ahead)).toBeLessThan(0.012);
        }
      }
    } else {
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
    }
  });
});

it('offers what is fitted, and falls back to the factory otherwise', () => {
  const offered = (model: VehicleModelId) => KIT_SLOTS.flatMap((slot) => kitFor(model, slot).map(({ id }) => id).filter((id) => id !== 'stock'));
  for (const model of ['h7', 'gt', 'hyper'] as const) expect(offered(model)).toEqual(['blade', 'deep']);
  for (const model of ['hatch', 'rally'] as const) expect(offered(model)).toEqual(['lip', 'blade', 'deep']);
  expect(offered('muscle')).toEqual(['splitter', 'blade', 'deep']);
  expect(parseVehicleConfig({ model: 'h7', parts: { frontBumper: 'splitter', sideSkirts: 'deep' } }).parts).toMatchObject({ frontBumper: 'stock', sideSkirts: 'deep' });
  // Names that were never offered.
  expect(parseVehicleConfig({ parts: { frontBumper: 'ram', sideSkirts: 'armored' } })).toEqual(defaultVehicleConfig());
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
  // Hit everywhere: what is on the nose comes off with it, the skirts stay.
  const bumper = car.group.getObjectByName('frontBumper_stock') as Mesh;
  const sag = () => {
    car.loosen([1, 1, 0, 0, 0, 0], 0, 4);
    const at = bumper.matrix.elements.slice();
    car.loosen([0, 0, 0, 0, 0, 0], 0, 4);
    return at;
  };
  // The bumper drops as far as without the kit.
  const dressed = sag();
  car.choose(stock);
  expect(dressed).toEqual(sag());
  car.choose(config);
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
