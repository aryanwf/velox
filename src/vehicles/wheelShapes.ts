/**
 * The shapes of every choice of wheel, made from the ones in the car files. Wheels are modelled at the origin, the axle
 * along x, so another car's factory rim fits by scaling, and a larger rim by moving points towards or away from the axle.
 * The attributes stay as the file has them, whatever is done to the points.
 */
import { BufferAttribute, Mesh, Vector3, type BufferGeometry, type Object3D } from 'three';
import { defaultVehicleConfig, FACTORY_RIMS, type PartId, type RimDesign, type VehicleConfig, type VehicleModelId } from '../core/vehicleConfig';
import { PLAYER_SPECS } from '../core/vehicleSpecs';

export type End = 'F' | 'R';
export type WheelSlot = 'rims' | 'tyres';
/** '' is the full model, the others the lighter copies. */
export type WheelLevel = '' | 'mid_' | 'far_';

export interface WheelSet {
  readonly rims: RimDesign;
  readonly tyres: PartId<'tyres'>;
  readonly size: PartId<'rimSize'>;
}

export const wheelSet = ({ parts }: VehicleConfig): WheelSet => ({ rims: parts.rims, tyres: parts.tyres, size: parts.rimSize });
export const factoryWheels = (model: VehicleModelId): WheelSet => wheelSet(defaultVehicleConfig(model));
/** Cars with the same key are drawn with the same wheel shapes. */
export const wheelKey = ({ rims, tyres, size }: WheelSet): string => `${rims} ${tyres} ${size}`;

/** Radius of the rim, front and rear, as given to wheel_set() in tools/blender/. Tyres are in PLAYER_SPECS. */
const RIM_RADIUS: Readonly<Record<VehicleModelId, readonly [front: number, rear: number]>> = {
  h7: [0.254, 0.267], hatch: [0.205, 0.205], muscle: [0.212, 0.212], rally: [0.216, 0.216], gt: [0.238, 0.238], hyper: [0.24, 0.25],
};

export function wheelSize(model: VehicleModelId, end: End): { readonly radius: number; readonly width: number; readonly rim: number } {
  const i = end === 'F' ? 0 : 1;
  const { radius, width } = PLAYER_SPECS[model].wheels[i * 2]!;
  return { radius, width, rim: RIM_RADIUS[model][i] };
}

/** Share of the tyre wall that a larger rim takes. */
const LARGER = 0.35;
/** How much larger the rim of the 'large' size is, in radius, metres. */
export function largerBy(model: VehicleModelId, end: End): number {
  const { radius, rim } = wheelSize(model, end);
  return LARGER * (radius - rim);
}

/** Within this distance of the axle are the hub and its nuts, which keep their size. */
const HUB = 0.075;
/** From this far inside the rim's radius outwards are barrel and lip, which move as one. */
const BARREL = 0.04;
/** From this far inside the tyre's radius outwards is the tread, which stays. */
const TREAD = 0.012;

/**
 * How far the deep dish's blades and hub come out, so that the caliper's pistons do not show through them on narrow
 * wheels. From tools/blender/road.py: the pistons reach 0.051 - 0.1 width along the axle, the blades' bevelled edge lies
 * at 0.1 width - 0.006.
 */
const dishOut = (width: number): number => Math.max(0, 0.058 - 0.2 * width);
/** The pieces of a rim that end this far inside its radius are hub and spokes. */
const CENTRE = 0.025;

/**
 * A copy to move points of, with the model's triangles only: a light list behind them (lightShapes.ts) holds for the
 * points as they were, so the copy gets its own. Its userData is its own too, which clone() would share.
 */
function copyOf(source: BufferGeometry): BufferGeometry {
  const out = source.clone();
  out.userData = {};
  const light = source.userData['light'] as readonly number[] | undefined;
  if (light) {
    out.setIndex(new BufferAttribute(source.index!.array.slice(0, light[0]), 1));
    out.setDrawRange(0, Infinity);
  }
  return out;
}

/** A copy with the pieces that stay within `within` of the axle moved `by` along it. A piece is what hangs together. */
function raised(source: BufferGeometry, within: number, by: number): BufferGeometry {
  const out = copyOf(source);
  const at = source.getAttribute('position');
  const index = out.index!;
  const parent: number[] = [];
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i]!)));
  // Vertices in one place are one, or every sharp edge would part a piece.
  const places = new Map<string, number>();
  const place = Array.from({ length: at.count }, (_, i) => {
    const key = `${at.getX(i).toFixed(5)} ${at.getY(i).toFixed(5)} ${at.getZ(i).toFixed(5)}`;
    let found = places.get(key);
    if (found === undefined) {
      found = parent.length;
      parent.push(found);
      places.set(key, found);
    }
    return found;
  });
  for (let i = 0; i < index.count; i += 3) {
    const first = find(place[index.getX(i)]!);
    parent[find(place[index.getX(i + 1)]!)] = first;
    parent[find(place[index.getX(i + 2)]!)] = first;
  }
  const reach: number[] = [];
  for (let i = 0; i < at.count; i++) {
    const piece = find(place[i]!);
    reach[piece] = Math.max(reach[piece] ?? 0, Math.hypot(at.getY(i), at.getZ(i)));
  }
  const position = out.getAttribute('position') as BufferAttribute;
  for (let i = 0; i < at.count; i++) {
    if (reach[find(place[i]!)]! < within) position.setX(i, at.getX(i) + by);
  }
  out.boundingBox = out.boundingSphere = null;
  return out;
}

/** New distance from the axle of a point `r` from it, and how much a step outwards grows there. */
type Remap = (r: number) => readonly [to: number, slope: number];

/** A stretch of the radius from `from` to `to` that ends up from `a` to `b`. */
const stretch = (r: number, from: number, to: number, a: number, b: number): readonly [number, number] => {
  const slope = (b - a) / (to - from);
  return [a + (r - from) * slope, slope];
};

/** The spokes get longer; hub and lip keep their shape. */
export const rimRemap = (rim: number, grow: number): Remap => (r) => {
  if (r <= HUB) return [r, 1];
  if (r >= rim - BARREL) return [r + grow, 1];
  return stretch(r, HUB, rim - BARREL, HUB, rim - BARREL + grow);
};

/** The bead goes out with the rim and the wall gets lower; the tread stays. */
export const tyreRemap = (rim: number, radius: number, grow: number): Remap => (r) => {
  if (r < rim) return [r + grow, 1];
  if (r >= radius - TREAD) return [r, 1];
  return stretch(r, rim, radius - TREAD, rim + grow, radius - TREAD);
};

/** A copy with other points and normals, and everything else as it was. */
function reshaped(source: BufferGeometry, move: (point: Vector3, normal: Vector3) => void): BufferGeometry {
  const out = copyOf(source);
  const position = out.getAttribute('position') as BufferAttribute;
  const normal = out.getAttribute('normal') as BufferAttribute | undefined;
  const point = new Vector3();
  const facing = new Vector3();
  for (let i = 0; i < position.count; i++) {
    point.fromBufferAttribute(position, i);
    if (normal) facing.fromBufferAttribute(normal, i);
    move(point, facing);
    position.setXYZ(i, point.x, point.y, point.z);
    if (normal) {
      facing.normalize();
      normal.setXYZ(i, facing.x, facing.y, facing.z);
    }
  }
  out.boundingBox = out.boundingSphere = null;
  return out;
}

/** `x` along the axle, `around` away from it. Normals go the other way round. */
export const scaled = (source: BufferGeometry, x: number, around: number): BufferGeometry =>
  reshaped(source, (point, normal) => {
    point.set(point.x * x, point.y * around, point.z * around);
    normal.set(normal.x / x, normal.y / around, normal.z / around);
  });

export const remapped = (source: BufferGeometry, remap: Remap): BufferGeometry =>
  reshaped(source, (point, normal) => {
    const r = Math.hypot(point.y, point.z);
    if (r < 1e-6) return;
    const [to, slope] = remap(r);
    const [y, z] = [point.y / r, point.z / r];
    const out = (normal.y * y + normal.z * z) / slope;
    const along = (normal.z * y - normal.y * z) / (to / r);
    normal.set(normal.x, out * y - along * z, out * z + along * y);
    point.set(point.x, y * to, z * to);
  });

/** The car whose factory rims are of a design, the one closest in size where several are. */
export function designSource(design: RimDesign, model: VehicleModelId, end: End): VehicleModelId | null {
  const { rim } = wheelSize(model, end);
  const owners = (Object.keys(FACTORY_RIMS) as VehicleModelId[]).filter((id) => FACTORY_RIMS[id] === design);
  owners.sort((a, b) => Math.abs(wheelSize(a, end).rim - rim) - Math.abs(wheelSize(b, end).rim - rim));
  return owners[0] ?? null;
}

export interface WheelShapes {
  /**
   * The rim or tyre of one axle of a car, or null if the files have none. The same choice gives the same object, and the
   * car's own at its own size is the one from the file. Freeing it frees the graphics card only; it can be drawn again.
   */
  get(model: VehicleModelId, level: WheelLevel, slot: WheelSlot, end: End, set: WheelSet): BufferGeometry | null;
}

/** `models` may still be filling up: a car's own and the one it borrows rims from have to be there when asked. */
export function createWheelShapes(models: Readonly<Partial<Record<VehicleModelId, Object3D>>>): WheelShapes {
  const made = new Map<string, BufferGeometry | null>();
  const filed = (model: VehicleModelId, name: string): BufferGeometry | null => {
    const node = models[model]?.children.find((child) => child.name === name);
    return node instanceof Mesh ? node.geometry : null;
  };

  /** At the car's own size. */
  const fitted = (model: VehicleModelId, level: WheelLevel, slot: WheelSlot, end: End, option: string): BufferGeometry | null => {
    const own = filed(model, `${level}${slot}_${option}_${end}`);
    if (own && slot === 'rims' && option === 'dish') {
      const { width, rim } = wheelSize(model, end);
      const by = dishOut(width);
      return by > 0 ? raised(own, rim - CENTRE, by) : own;
    }
    if (own || slot !== 'rims') return own;
    const from = designSource(option as RimDesign, model, end);
    const source = from && filed(from, `${level}rims_stock_${end}`);
    if (!from || !source) return null;
    const [to, was] = [wheelSize(model, end), wheelSize(from, end)];
    return scaled(source, to.width / was.width, to.rim / was.rim);
  };

  return {
    get(model, level, slot, end, set) {
      const chosen = slot === 'tyres' ? set.tyres : set.rims;
      const option = slot === 'rims' && chosen === FACTORY_RIMS[model] ? 'stock' : chosen;
      const key = `${model} ${level}${slot} ${end} ${option} ${set.size}`;
      let shape = made.get(key);
      if (shape === undefined) {
        shape = fitted(model, level, slot, end, option);
        if (shape && set.size === 'large') {
          const { rim, radius } = wheelSize(model, end);
          const grow = largerBy(model, end);
          shape = remapped(shape, slot === 'rims' ? rimRemap(rim, grow) : tyreRemap(rim, radius, grow));
        }
        made.set(key, shape);
      }
      return shape;
    },
  };
}
