import { Mesh, MeshBasicMaterial, type BufferGeometry } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { defaultVehicleConfig, parseVehicleConfig, SPOILER_DESIGNS, spoilersFor, VEHICLE_MODELS, type VehicleModelId } from '../../src/core/vehicleConfig';
import { PLAYER_SPECS } from '../../src/core/vehicleSpecs';
import { allCars } from './carFiles';

vi.mock('three/examples/jsm/loaders/GLTFLoader.js', async () => (await import('./carFiles')).loaderFromDisk());

const { CAR_MODELS, fitCar } = await import('../../src/vehicles/carModels');
await allCars();
const { LONGEST_EDGE, readyForDents } = await import('../../src/vehicles/damage');
const { plain } = await import('../../src/vehicles/plainGeometry');
const { DEPTHS, deckEnd, spoilerShape } = await import('../../src/vehicles/spoilers');
const { DECKS, FITS } = await import('../../src/vehicles/spoilerFits');
const { BLACK_ZONE, SPOILER_ZONE } = await import('../../src/vehicles/heroMaterial');

type Triangle = readonly number[];

/** The painted body of a car behind its middle, as triangles. Read before any test takes the models apart. */
const bodies = Object.fromEntries(VEHICLE_MODELS.map((id) => {
  const out: Triangle[] = [];
  for (const node of CAR_MODELS[id]!.children) {
    if (!(node instanceof Mesh) || /^(mid|far|decal)_|rims|tyres|disc|caliper|flap|steering|spoiler|glass|_(mesh|dish|scoop|vented)$/.test(node.name)) continue;
    const geometry = plain(node);
    const at = geometry.getAttribute('position');
    const index = geometry.index!;
    for (let i = 0; i < index.count; i += 3) {
      const corners = [0, 1, 2].map((k) => index.getX(i + k));
      if (corners.every((c) => at.getZ(c) < 0.8 || at.getY(c) < 0.6)) continue;
      out.push(corners.flatMap((c) => [at.getX(c), at.getY(c), at.getZ(c)]));
    }
  }
  return [id, out];
})) as unknown as Record<VehicleModelId, Triangle[]>;

/** Heights of the triangles above and below (x, z). */
function heights(list: readonly Triangle[], x: number, z: number): number[] {
  const out: number[] = [];
  for (const [ax, ay, az, bx, by, bz, cx, cy, cz] of list as number[][]) {
    const d = (bz! - cz!) * (ax! - cx!) + (cx! - bx!) * (az! - cz!);
    if (Math.abs(d) < 1e-12) continue;
    const u = ((bz! - cz!) * (x - cx!) + (cx! - bx!) * (z - cz!)) / d;
    const v = ((cz! - az!) * (x - cx!) + (ax! - cx!) * (z - cz!)) / d;
    if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
    out.push(u * ay! + v * by! + (1 - u - v) * cy!);
  }
  return out;
}

/** Height of the body under (x, z), or null where there is none. */
const surface = (id: VehicleModelId, x: number, z: number): number | null => {
  const found = heights(bodies[id], x, z);
  return found.length > 0 ? Math.max(...found) : null;
};

/** The same, bridging the narrow gaps between panels. */
const panels = (id: VehicleModelId, x: number, z: number): number | null => {
  const found = [-0.012, 0, 0.012].flatMap((aside) => surface(id, x + aside, z) ?? []);
  return found.length > 0 ? Math.max(...found) : null;
};

function triangles(shape: BufferGeometry): Triangle[] {
  const at = shape.getAttribute('position');
  const index = shape.index!;
  return Array.from({ length: index.count / 3 }, (_, t) => [0, 1, 2].flatMap((k) => {
    const i = index.getX(t * 3 + k);
    return [at.getX(i), at.getY(i), at.getZ(i)];
  }));
}

const points = (shape: BufferGeometry) => {
  const at = shape.getAttribute('position');
  const zone = shape.getAttribute('uv1');
  return Array.from({ length: at.count }, (_, i) => ({ x: at.getX(i), y: at.getY(i), z: at.getZ(i), zone: Math.round(zone.getX(i) * 32) }));
};

const fitted = VEHICLE_MODELS.flatMap((id) => spoilersFor(id).flatMap(({ id: design }) => SPOILER_DESIGNS.filter((d) => d === design).map((d) => [id, d] as const)));

it('the deck tables follow the models', () => {
  for (const id of VEHICLE_MODELS) {
    const { x: xs, end, y } = DECKS[id];
    xs.forEach((x, i) => {
      DEPTHS.forEach((depth, k) => {
        const z = end[i]! - depth;
        // Beside the middle, and on both sides.
        for (const side of [-1, 1]) {
          const found = panels(id, side * (x + 0.001), z);
          // A wiper or an aerial on the roof, and the spine of the hypercar's engine cover, stand above the deck.
          if (found !== null && found - y[i]![k]! > 0.015) continue;
          expect(found, `${id} at x ${side * x} z ${z.toFixed(3)}`).not.toBeNull();
          expect(Math.abs(found! - y[i]![k]!), `${id} at x ${side * x} z ${z.toFixed(3)}`).toBeLessThan(0.01);
        }
      });
    });
  }
});

describe.each(fitted)('%s with %s', (id, design) => {
  const full = spoilerShape(id, design, '');

  it('is made like the models, closed, and light enough', () => {
    const own = CAR_MODELS[id]!.children.find((node) => node.name === 'spoiler_stock') as Mesh | undefined;
    for (const level of ['', 'mid_', 'far_'] as const) {
      const shape = spoilerShape(id, design, level);
      for (const name of ['position', 'normal', 'uv', 'uv1', 'uv2']) {
        expect(shape.getAttribute(name).itemSize, name).toBe(own?.geometry.getAttribute(name)?.itemSize ?? shape.getAttribute(name).itemSize);
        expect(shape.getAttribute(name).count).toBe(shape.getAttribute('position').count);
      }
      expect([...shape.getAttribute('position').array].every(Number.isFinite)).toBe(true);
      // Every edge is shared by two triangles that run along it in opposite directions.
      const at = shape.getAttribute('position');
      const place = (i: number) => `${at.getX(i).toFixed(4)} ${at.getY(i).toFixed(4)} ${at.getZ(i).toFixed(4)}`;
      const edges = new Map<string, number>();
      const index = shape.index!;
      for (let i = 0; i < index.count; i += 3) {
        for (let k = 0; k < 3; k++) {
          const [a, b] = [place(index.getX(i + k)), place(index.getX(i + ((k + 1) % 3)))];
          if (a === b) continue;
          edges.set(`${a}|${b}`, (edges.get(`${a}|${b}`) ?? 0) + 1);
          edges.set(`${b}|${a}`, (edges.get(`${b}|${a}`) ?? 0) - 1);
        }
      }
      expect([...edges.values()].filter((n) => n !== 0).length, level).toBe(0);
    }
    expect(full.index!.count / 3).toBeLessThan(6000);
    expect(spoilerShape(id, design, 'far_').index!.count / 3).toBeLessThan(900);
    for (const { zone } of points(full)) expect([SPOILER_ZONE, BLACK_ZONE]).toContain(zone);
  });

  it('meets the body and stays out of it', () => {
    if (design === 'lip' || design === 'ducktail') {
      // Nothing floats: looked up from below, what lies on the deck is in contact all along its underside.
      const under = triangles(full);
      const fit = FITS[id][design]!;
      for (let x = -fit.half + fit.tip; x <= fit.half - fit.tip; x += 0.07) {
        const rear = deckEnd(DECKS[id], x) - 0.06;
        for (let z = rear - fit.chord * 0.25; z <= rear; z += 0.02) {
          const body = panels(id, x, z);
          if (body === null) continue;
          const lowest = heights(under, x, z).reduce((a, b) => Math.min(a, b), Infinity);
          expect(lowest - body, `${x.toFixed(2)} ${z.toFixed(2)}`).toBeLessThan(0.004);
          expect(lowest - body, `${x.toFixed(2)} ${z.toFixed(2)}`).toBeGreaterThan(-0.03);
        }
      }
    } else {
      // Each stand stands on the deck, let into it far enough to close the joint and no further.
      const fit = FITS[id][design];
      const under = triangles(full);
      const middle = deckEnd(DECKS[id], 0) - fit.ahead - fit.chord / 2;
      for (const side of [-1, 1]) {
        for (const along of [-0.03, 0, 0.03]) {
          const [x, z] = [side * fit.stand, middle + fit.standFoot + along];
          const gap = Math.min(...heights(under, x, z)) - surface(id, x, z)!;
          expect(gap, `${x} ${z.toFixed(2)}`).toBeLessThan(0.004);
          expect(gap, `${x} ${z.toFixed(2)}`).toBeGreaterThan(-0.03);
        }
      }
      // The blade and its plates are clear of the body.
      for (const p of points(full).filter((q) => q.zone === SPOILER_ZONE)) {
        const body = surface(id, p.x, p.z);
        if (body !== null) expect(p.y - body).toBeGreaterThan(0.015);
      }
    }
  });

  it('stays within the car, and no higher than its roof', () => {
    const { width, length, height } = PLAYER_SPECS[id];
    for (const p of points(full)) {
      expect(Math.abs(p.x)).toBeLessThan(width / 2 - 0.08);
      expect(p.z).toBeLessThan(length / 2 + 0.06);
      expect(p.y).toBeLessThan(height + (id === 'hatch' ? 0.07 : 0.005));
    }
  });
});

it('offers what is fitted, and falls back to the factory part otherwise', () => {
  expect(spoilersFor('hyper').map((o) => o.id)).toEqual(['stock', 'wing', 'gt']);
  expect(spoilersFor('h7').map((o) => o.id)).toEqual(['stock', 'lip', 'ducktail', 'wing', 'gt']);
  expect(spoilersFor('rally').map((o) => o.id)).toEqual(['stock', 'lip', 'ducktail', 'wing', 'gt', 'none']);
  expect(parseVehicleConfig({ model: 'hyper', parts: { spoiler: 'ducktail' } }).parts.spoiler).toBe('stock');
  expect(parseVehicleConfig({ model: 'h7', parts: { spoiler: 'wing' }, spoilerFinish: 'carbon' })).toMatchObject({ parts: { spoiler: 'wing' }, spoilerFinish: 'carbon' });
  expect(parseVehicleConfig({ model: 'h7', spoilerFinish: 'chrome' }).spoilerFinish).toBe('body');
  // A save from before the finishes.
  const { spoilerFinish: _, ...old } = defaultVehicleConfig('gt');
  expect(parseVehicleConfig(old)).toEqual(defaultVehicleConfig('gt'));
});

it.each(VEHICLE_MODELS)('the %s wears them in place of its own, through damage and repair', (model) => {
  const materials = { body: new MeshBasicMaterial(), decals: new MeshBasicMaterial(), glass: new MeshBasicMaterial() };
  const car = fitCar(model, materials);
  // As the game readies a car.
  car.lighten();
  readyForDents(car.group.children, car.spec, LONGEST_EDGE.near);
  const factory: Mesh[] = [];
  car.group.traverse((node) => /^(far_)?(decal_)?spoiler_stock/.test(node.name) && factory.push(node as Mesh));
  const own = factory.reduce((sum, { geometry }) => sum + Math.min(geometry.index!.count, geometry.drawRange.count) / 3, 0);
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
  /** Draw calls of the car. */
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
  for (const design of SPOILER_DESIGNS) {
    if (!spoilersFor(model).some(({ id }) => id === design)) continue;
    car.choose({ ...stock, parts: { ...stock.parts, spoiler: design } });
    const added = (['', 'far_'] as const).reduce((sum, level) => sum + spoilerShape(model, design, level).index!.count / 3, 0);
    const expected = whole + added - own;
    expect(drawn(), design).toBe(expected);
    // Drawn with what it hangs beside, as the factory's is.
    expect(draws(), design).toBeLessThanOrEqual(pieces);
    const built = car.group.getObjectByName('spoiler_built') as Mesh;
    const triangles = built.geometry.index!.count;
    // Hit everywhere it comes loose, and nothing is left to make: it was built with short edges.
    car.loosen([1, 1, 1, 1, 1, 1], 30, 4);
    expect(built.userData['loose'], design).toBe(true);
    expect(built.visible).toBe(true);
    expect(factory.every((node) => !node.visible)).toBe(true);
    expect(built.geometry.index!.count).toBe(triangles);
    car.loosen([0, 0, 0, 0, 0, 0], 30, 4);
    expect(built.userData['loose']).toBe(false);
    expect(drawn(), design).toBe(expected);
  }
  car.choose(stock);
  expect(drawn()).toBe(whole);
});
