/**
 * The parts of the body kit, built here and fitted to each car like the spoilers: a lip or a splitter under the nose,
 * blades or deep skirts along the sills and a diffuser under the tail. They are added to the factory's parts.
 */
import type { BufferGeometry } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { KitDesign, VehicleModelId } from '../core/vehicleConfig';
import { PLAYER_SPECS } from '../core/vehicleSpecs';
import { NOSE_X, NOSES, SILLS, TAIL_X, TAILS } from './bodyKitFits';
import { BLACK_ZONE, KIT_ZONE } from './heroMaterial';
import { between, evened, FINE, shortenEdges, skin, stations, towardsTip } from './spoilers';
import type { WheelLevel } from './wheelShapes';

type Point = readonly [x: number, y: number, z: number];
/** A place in a section: across (z or x) and height. */
type Flat = readonly [across: number, y: number];

const read = (xs: readonly number[], values: readonly number[], at: number): number => {
  const [a, b, t] = between(xs, at);
  return values[a]! + (values[b]! - values[a]!) * t;
};

/** The nose of a car at x: how far it reaches ahead, on an even curve, and the height of its underside. */
export function noseAt(model: VehicleModelId): (x: number) => readonly [ahead: number, under: number] {
  const nose = NOSES[model];
  // Over the part that the kit covers, which keeps the curve close.
  const count = NOSE_X.filter((x) => x <= nose.half + 0.03).length;
  const ahead = evened(NOSE_X.slice(0, count), nose.ahead.slice(0, count));
  return (x) => [ahead(x), read(NOSE_X, nose.under, Math.abs(x))];
}

/**
 * A chin lip: it starts under the bumper, comes a little way ahead of it and turns down. Sections are given behind the
 * nose (+) and above its underside.
 */
function lip(model: VehicleModelId, level: WheelLevel): BufferGeometry[] {
  const { half } = NOSES[model];
  const at = noseAt(model);
  const section: readonly Flat[] = [
    [0.09, 0.008], [0.04, 0.012], [0.008, 0.014], [-0.014, -0.001], [-0.03, -0.018], [-0.031, -0.031], [-0.024, -0.038], [-0.008, -0.038], [0.04, -0.03], [0.09, -0.004],
  ];
  const rings = stations(half, FINE[level].span).map((x) => {
    const [ahead, under] = at(x);
    const full = towardsTip(x, half, 0.1, 0.12);
    return section.map(([back, up]): Point => [x, under + (back > 0 ? up * (up < 0 ? full : 1) : up * full + 0.008 * (1 - full)), -ahead + (back < 0 ? back * full : back)]);
  });
  return [skin(rings, KIT_ZONE, ([, y]) => (y < 0 ? 0.8 : 1))];
}

/** How far the splitter comes out ahead of the bumper, and how far back under it goes. */
export const SPLITTER = { ahead: 0.065, back: 0.2, thick: 0.02 } as const;

/** A flat blade ahead of the nose, with a small fence at each end and two stays. */
function splitter(model: VehicleModelId, level: WheelLevel): BufferGeometry[] {
  const { half, stay } = NOSES[model];
  const at = noseAt(model);
  const { ahead: out, back, thick } = SPLITTER;
  const section: readonly Flat[] = [[back, 0.004], [0.04, 0.004], [-out + 0.012, 0.002], [-out, -0.004], [-out + 0.002, -0.011], [-out + 0.014, thick * -0.8], [back, thick * -0.8]];
  // The front wheels turn behind the corners: the blade is not as deep there.
  const wheel = PLAYER_SPECS[model].wheels[0]!;
  const tyre = Math.hypot(wheel.radius, wheel.width / 2) - wheel.position[2];
  const rings = stations(half, FINE[level].span).map((x) => {
    const [ahead, under] = at(x);
    const full = towardsTip(x, half, 0.09, 0);
    const depth = Math.abs(x) > 0.55 ? Math.min(back, Math.max(0.05, ahead - tyre - 0.03)) : back;
    return section.map(([b, up]): Point => [x, under + up, -ahead + (b === back ? depth : b < 0 ? b * full + 0.01 * (1 - full) : b)]);
  });
  const parts = [skin(rings, KIT_ZONE, ([, y, z]) => (y < 0.3 && z > 0 ? 0.8 : 1))];
  const steps = level === '' ? 6 : level === 'mid_' ? 4 : 3;
  for (const side of [-1, 1]) {
    // A stay, round, from the blade back and up into the bumper.
    const [ahead, under] = at(stay.x);
    const foot: Flat = [-ahead - out + 0.04, under - 0.001];
    const head: Flat = [-stay.ahead + 0.012, under + stay.rise];
    const rod = [foot, head].map(([z, y]) => Array.from({ length: steps }, (_, k): Point => {
      const a = (k / steps) * 2 * Math.PI;
      return [side * stay.x + Math.cos(a) * 0.006, y + Math.sin(a) * 0.006, z - Math.sin(a) * 0.004];
    }));
    parts.push(skin(rod, BLACK_ZONE, () => 0.9));
    // The fence, just inside the tip: an outline behind the nose and above the blade, rising towards the back.
    const x = side * (half - 0.035);
    const [tip, low] = at(x);
    const outline: readonly Flat[] = [[-out + 0.03, -0.006], [0.035, -0.006], [0.045, 0.048], [0.015, 0.05], [-out + 0.045, 0.012]];
    const plate = [-0.005, 0.005].map((w) => outline.map(([b, up]): Point => [x + w, low + up, -tip + b]));
    parts.push(skin(plate, BLACK_ZONE, () => 1));
  }
  return parts;
}

/** How far the blade of a skirt stands out from the sill, and how thick it is. */
const BLADE = { out: 0.035, thick: 0.016, edge: 0.004 } as const;

/** Places along a sill, closer together at its ends, and how full a part is at each. */
function alongSill(model: VehicleModelId, level: WheelLevel, over: number) {
  const { z: [front, rear], out, up } = SILLS[model];
  const n = level === '' ? 22 : level === 'mid_' ? 12 : 6;
  const length = rear - front;
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = 0.5 * (i / n) + 0.5 * (0.5 - 0.5 * Math.cos((Math.PI * i) / n));
    const z = front + length * t;
    const places = out.map((_, k) => k / (out.length - 1));
    // 0 at the two ends .. 1 from `over` metres inside them on; rounding must not take it below.
    const inside = Math.min(1, Math.max(0, Math.min(z - front, rear - z) / over));
    return { z, out: read(places, out, t), up: read(places, up, t), full: Math.sqrt(inside * (2 - inside)) };
  });
}

/** A thin blade along the foot of each sill, with a small upright fin at its rear end. */
function blades(model: VehicleModelId, level: WheelLevel): BufferGeometry[] {
  const { z: [, rear], under } = SILLS[model];
  const places = alongSill(model, level, 0.14);
  const { out: reach, thick, edge } = BLADE;
  const parts: BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const tipAt = (out: number, full: number) => out + 0.006 + (reach - 0.006) * full;
    const rings = places.map(({ z, out, full }) => {
      const tip = tipAt(out, full) - edge;
      const section: readonly Flat[] = [[out - 0.075, under + 0.006], [out - 0.012, under + 0.006], [tip, under], [tip, under + 0.006 - thick], [out - 0.075, under + 0.006 - thick]];
      return section.map(([x, y]): Point => [side * x, y, z]);
    });
    parts.push(skin(rings, KIT_ZONE, () => 0.9));
    // The edge is black and takes in no light: a painted one draws a bright, broken line along the whole car.
    const lip = places.map(({ z, out, full }) => {
      const tip = tipAt(out, full);
      const section: readonly Flat[] = [[tip - edge, under], [tip, under - 0.003], [tip, under + 0.008 - thick], [tip - edge, under + 0.006 - thick]];
      return section.map(([x, y]): Point => [side * x, y, z]);
    });
    parts.push(skin(lip, BLACK_ZONE, () => 0.15));
    const at = (z: number) => read(places.map((p) => p.z), places.map((p) => tipAt(p.out, p.full)), z);
    const fin: readonly Flat[] = [[rear - 0.21, under - 0.004], [rear - 0.035, under - 0.004], [rear - 0.025, under + 0.052], [rear - 0.065, under + 0.052]];
    const faces = [-0.006, 0.002].map((w) => fin.map(([z, y]): Point => [side * (at(z) - 0.008 + w), y, z]));
    parts.push(skin(faces, BLACK_ZONE, () => 1));
  }
  return parts;
}

/** A fairing over the foot of each sill that stands out further low down, and fades into it at both ends. */
function deep(model: VehicleModelId, level: WheelLevel): BufferGeometry[] {
  const { under } = SILLS[model];
  const places = alongSill(model, level, 0.2);
  const parts: BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const rings = places.map(({ z, out, up, full }) => {
      // From inside the sill, over a shoulder and a crease, to a foot just below its underside.
      const wide = out + 0.004 + 0.026 * full;
      const section: readonly Flat[] = [
        [up - 0.012, under + 0.07 * (0.6 + 0.4 * full)], [up - 0.008 + 0.016 * full, under + 0.064 * (0.6 + 0.4 * full)],
        [wide - 0.008, under + 0.026], [wide, under + 0.008], [wide, under - 0.008 * full], [wide - 0.008, under - 0.012 * full],
        [out - 0.07, under - 0.01 * full], [out - 0.07, under + 0.006],
      ];
      return section.map(([x, y]): Point => [side * x, y, z]);
    });
    parts.push(skin(rings, KIT_ZONE, ([, y]) => (y < under ? 0.8 : 1)));
  }
  return parts;
}

/** A sloped panel under the rear bumper, with four fins and a deeper plate at each side. */
function diffuser(model: VehicleModelId, level: WheelLevel): BufferGeometry[] {
  const { floor: [start, floor], edge, lip: height, fins } = TAILS[model]!;
  const half = 0.6;
  const rearOf = evened(TAIL_X, edge);
  const n = level === '' ? 14 : level === 'mid_' ? 8 : 4;
  const rings = stations(half, n).map((x) => {
    const rear = rearOf(x);
    const section: readonly Flat[] = [
      [start, floor + 0.008], [rear - 0.05, height + 0.014], [rear - 0.002, height + 0.008], [rear + 0.016, height - 0.014], [rear + 0.012, height - 0.042], [rear - 0.014, height - 0.048], [start + 0.16, floor - 0.022], [start, floor - 0.006],
    ];
    return section.map(([z, y]): Point => [x, y, z]);
  });
  const parts = [skin(rings, KIT_ZONE, () => 0.8)];
  /** A plate from front to back that hangs from the panel. */
  const plate = (x: number, thick: number, deepest: number) => {
    const rear = rearOf(x);
    const outline: readonly Flat[] = [
      [start + 0.05, floor - 0.006], [rear - 0.05, height - 0.03], [rear + 0.072, height - 0.044], [rear + 0.072, height - deepest + 0.022], [rear - 0.07, height - deepest],
    ];
    parts.push(skin([-thick / 2, thick / 2].map((w) => outline.map(([z, y]): Point => [x + w, y, z])), BLACK_ZONE, ([, y]) => (y > height - 0.03 ? 0.7 : 1)));
  };
  for (const x of fins) for (const side of [-1, 1]) plate(side * x, 0.011, 0.112);
  for (const x of [-half, half]) plate(x, 0.016, 0.128);
  return parts;
}

const BUILD: Readonly<Record<KitDesign, (model: VehicleModelId, level: WheelLevel) => BufferGeometry[]>> = { lip, splitter, blade: blades, deep, race: diffuser };

const made = new Map<string, BufferGeometry>();

/** One design on one car, at one level of detail. Built when first asked for and then kept. */
export function kitShape(model: VehicleModelId, design: KitDesign, level: WheelLevel): BufferGeometry {
  const key = `${model} ${design} ${level}`;
  let shape = made.get(key);
  if (!shape) {
    shape = mergeGeometries(BUILD[design](model, level)) as BufferGeometry;
    // As for the spoilers: only the player's car.
    if (level === '') shortenEdges(shape);
    shape.computeBoundingBox();
    shape.computeBoundingSphere();
    made.set(key, shape);
  }
  return shape;
}
