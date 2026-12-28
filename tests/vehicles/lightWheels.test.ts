import { Mesh, MeshBasicMaterial, type BufferGeometry, type Object3D } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { LAYER } from '../../src/core/stages';
import { defaultVehicleConfig, FACTORY_RIMS, parseVehicleConfig } from '../../src/core/vehicleConfig';
import { allCars } from './carFiles';

vi.mock('three/examples/jsm/loaders/GLTFLoader.js', async () => (await import('./carFiles')).loaderFromDisk());

const { CAR_MODELS, fitCar } = await import('../../src/vehicles/carModels');
await allCars();
const { createWheelShapes, factoryWheels } = await import('../../src/vehicles/wheelShapes');
const { LONGEST_EDGE, readyForDents } = await import('../../src/vehicles/damage');

const materials = { body: new MeshBasicMaterial(), decals: new MeshBasicMaterial(), glass: new MeshBasicMaterial() };
const fitted = (id: 'h7' | 'hatch') => {
  const car = fitCar(id, materials);
  return {
    choose: (parts: object = {}) => {
      const config = defaultVehicleConfig(id);
      car.choose(parseVehicleConfig({ ...config, parts: { ...config.parts, ...parts } }));
    },
    /** As before the first frame. */
    ready: () => {
      car.lighten();
      readyForDents(car.group.children, car.spec, LONGEST_EDGE.near);
      car.merge();
    },
    group: car.group,
  };
};

/** Shapes whose ranges reach past their index, and painted ones in full detail without a light list. */
function wrong(root: Object3D): string[] {
  const out: string[] = [];
  root.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    const { index, userData, drawRange } = node.geometry as BufferGeometry;
    const size = index?.count ?? 0;
    for (const which of ['light', 'dents']) {
      const ranges = userData[which] as number[] | undefined;
      if (ranges && (ranges[0]! + ranges[1]! > size || ranges[2]! + ranges[3]! > size)) out.push(`${node.name}: ${which} ${ranges} in ${size}`);
    }
    if (Number.isFinite(drawRange.count) && drawRange.start + drawRange.count > size) out.push(`${node.name}: draws past ${size}`);
    const painted = node.material === materials.body && node.layers.mask === 1 << LAYER.DETAIL_NO_REFLECT && node.name !== 'steering';
    if (painted && size > 0 && !userData['light']) out.push(`${node.name}: no light list`);
  });
  return out;
}

describe('light lists of wheels made from other shapes', () => {
  // Larger rims of the other car's design, chosen before anything is prepared.
  const h7 = fitted('h7');
  const hatch = fitted('hatch');
  h7.choose({ rimSize: 'large', rims: FACTORY_RIMS.hatch, tyres: 'rally' });
  h7.ready();

  it('keeps every range within its index, through any order of choices on two cars', () => {
    expect(wrong(h7.group)).toEqual([]);
    h7.choose();
    expect(wrong(h7.group)).toEqual([]);
    // The hatch's own shapes have been copied from, and it is prepared only now.
    hatch.ready();
    expect(wrong(hatch.group)).toEqual([]);
    hatch.choose({ rims: FACTORY_RIMS.h7, rimSize: 'large' });
    expect(wrong(hatch.group)).toEqual([]);
    for (const parts of [{ rimSize: 'large' }, { rims: 'dish' }, { rims: FACTORY_RIMS.hatch }, {}]) {
      h7.choose(parts);
      expect(wrong(h7.group), JSON.stringify(parts)).toEqual([]);
    }
    hatch.choose();
    expect(wrong(hatch.group)).toEqual([]);
  });

  it('copies only the model\'s triangles of a prepared shape, so that the copy gets a list of its own', () => {
    const shapes = createWheelShapes(CAR_MODELS);
    const own = factoryWheels('h7');
    const stock = shapes.get('h7', '', 'tyres', 'F', own)!;
    const [model] = stock.userData['light'] as [number];
    expect(stock.index!.count).toBeGreaterThan(model);
    const large = shapes.get('h7', '', 'tyres', 'F', { ...own, size: 'large' })!;
    expect(large.index!.count).toBe(model);
    expect(large.userData).toEqual({});
  });
});
