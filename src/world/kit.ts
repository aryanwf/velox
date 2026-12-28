import { BufferAttribute, BufferGeometry, Float32BufferAttribute, Vector3 } from 'three';
import { TUNNEL } from './districts';
import { orreryGeometry } from './orrery';

/** Material layers, stored in `kit.x`. */
export const LAYER_OF = {
  concrete: 0,
  brick: 1,
  plaster: 2,
  stone: 3,
  paintedMetal: 4,
  rust: 5,
  corrugated: 6,
  panels: 7,
} as const;

export type KitName =
  | 'box'
  | 'strip'
  | 'beam'
  | 'lightStrip'
  | 'pipe'
  | 'pipeBracket'
  | 'acUnit'
  | 'balcony'
  | 'fireEscape'
  | 'louvre'
  | 'duct'
  | 'awning'
  | 'waterTank'
  | 'roofUnit'
  | 'antenna'
  | 'roofHut'
  | 'lamp'
  | 'bollard'
  | 'gantry'
  | 'footbridge'
  | 'cables'
  | 'bin'
  | 'cabinet'
  | 'standpipe'
  | 'newsbox'
  | 'dumpster'
  | 'barrier'
  | 'adPanel'
  | 'shelter'
  | 'kiosk'
  | 'treePlanter'
  | 'guardRail'
  | 'jersey'
  | 'hoarding'
  | 'cone'
  | 'pipeBridge'
  | 'lightString'
  | 'signGantry'
  | 'tunnelSection'
  | 'tunnelPortal'
  | 'laneSignal'
  | 'orrery'
  | 'exitDoor'
  | 'conveyor'
  | 'pipeRack'
  | 'gatehouse'
  | 'pallets'
  | 'sosPoint'
  | 'jetFan'
  | 'parapet'
  | 'noiseWall'
  | 'scaffold'
  | 'fence'
  | 'container'
  | 'silo'
  | 'tank'
  | 'chimney'
  | 'crane'
  | 'rumble'
  | 'tyreWall'
  | 'catchFence'
  | 'chevronL'
  | 'chevronR'
  | 'brake1'
  | 'brake2'
  | 'brake3'
  | 'startGantry'
  | 'startLine'
  | 'gridBox'
  | 'grandstand'
  | 'crowd';

/** Slices of a building along the road. */
export const SLICES = 8;

export type Kit = Record<KitName, BufferGeometry>;

/** Centre of the lit underside of `lamp`, relative to the pole foot. */
export const LAMP_HEAD: readonly [number, number, number] = [-2.6, 8.5, 0];

type Vec = readonly [number, number, number];
type Rect = readonly [number, number, number, number];

interface Paint {
  readonly layer: number;
  readonly color: Vec;
  readonly glow: number;
}

const paint = (layer: number, r: number, g: number, b: number): Paint => ({ layer, color: [r, g, b], glow: 0 });
const light = (r: number, g: number, b: number, glow: number): Paint => ({ layer: LAYER_OF.paintedMetal, color: [r, g, b], glow });

const METAL = LAYER_OF.paintedMetal;
const IRON = paint(METAL, 0.05, 0.055, 0.058);
const BLACK = paint(METAL, 0.018, 0.02, 0.022);
const STEEL = paint(METAL, 0.17, 0.18, 0.18);
const PALE = paint(METAL, 0.32, 0.32, 0.3);
/** Street furniture is enamelled in navy and oxblood. */
const NAVY = paint(METAL, 0.045, 0.07, 0.105);
const OXBLOOD = paint(METAL, 0.095, 0.035, 0.03);
/** Street light: a cold white. Warm light is left to windows and shops. */
const PEARL: Vec = [0.8, 0.9, 1];
const COPPER = paint(METAL, 0.12, 0.052, 0.03);
const VERDIGRIS = paint(METAL, 0.06, 0.15, 0.13);
const GLASS = paint(METAL, 0.025, 0.035, 0.04);
const RUST = paint(LAYER_OF.rust, 0.2, 0.095, 0.045);
const CONCRETE = paint(LAYER_OF.concrete, 0.24, 0.235, 0.22);
const PANELS = paint(LAYER_OF.panels, 0.2, 0.2, 0.19);

/** Faces are named by axis: lower case points to the negative side, upper case to the positive side. */
const ALL = 'xXyYzZ';
/** Corner bits: 1 = +x, 2 = +y, 4 = +z. Counter-clockwise from outside. */
const FACES: Record<string, readonly [number, number, number, number]> = {
  x: [0, 4, 6, 2],
  X: [5, 1, 3, 7],
  y: [0, 1, 5, 4],
  Y: [2, 6, 7, 3],
  z: [1, 0, 2, 3],
  Z: [4, 5, 7, 6],
};

class Builder {
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly colors: number[] = [];
  private readonly kit: number[] = [];

  private vertex(p: Vector3, n: Vector3, m: Paint): void {
    this.positions.push(p.x, p.y, p.z);
    this.normals.push(n.x, n.y, n.z);
    this.colors.push(...m.color);
    this.kit.push(m.layer, m.glow);
  }

  private smooth(p: readonly Vector3[], n: readonly Vector3[], m: Paint): void {
    for (let i = 1; i < p.length - 1; i++) {
      for (const k of [0, i, i + 1]) this.vertex(p[k], n[k], m);
    }
  }

  /** Flat convex polygon, counter-clockwise from the front. */
  polygon(points: readonly Vector3[], m: Paint): this {
    const n = new Vector3()
      .subVectors(points[1], points[0])
      .cross(new Vector3().subVectors(points[2], points[0]))
      .normalize();
    this.smooth(points, points.map(() => n), m);
    return this;
  }

  face(points: readonly Vec[], m: Paint): this {
    return this.polygon(points.map((p) => new Vector3(...p)), m);
  }

  /** Both sides, for sheets without thickness. */
  sheet(points: readonly Vec[], m: Paint, back = m): this {
    return this.face(points, m).face([...points].reverse(), back);
  }

  /** Box from its lower to its upper corner; a zero-size axis with one face gives a single quad. */
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, m: Paint, faces = ALL): this {
    return this.taper(y0, [x0, z0, x1, z1], y1, [x0, z0, x1, z1], m, faces);
  }

  /** Box whose bottom and top rectangles (x0, z0, x1, z1) differ. */
  taper(y0: number, low: Rect, y1: number, high: Rect, m: Paint, faces = ALL, inside = false): this {
    const corner = (i: number): Vector3 => {
      const r = i & 2 ? high : low;
      return new Vector3(r[i & 1 ? 2 : 0], i & 2 ? y1 : y0, r[i & 4 ? 3 : 1]);
    };
    for (const f of faces) {
      const points = FACES[f].map(corner);
      this.polygon(inside ? points.reverse() : points, m);
    }
    return this;
  }

  /** The walls of a box seen from within, for niches. */
  niche(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, m: Paint, faces: string): this {
    return this.taper(y0, [x0, z0, x1, z1], y1, [x0, z0, x1, z1], m, faces, true);
  }

  /** Box with chamfered upper edges. */
  bevelBox(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, bevel: number, m: Paint, bottom = false): this {
    const rim: Rect = [x0, z0, x1, z1];
    const top: Rect = [x0 + bevel, z0 + bevel, x1 - bevel, z1 - bevel];
    this.taper(y0, rim, y1 - bevel, rim, m, bottom ? 'xXzZy' : 'xXzZ');
    return this.taper(y1 - bevel, rim, y1, top, m, 'xXzZY');
  }

  /** Flat border between two rectangles: (z, y) for X faces, (x, y) for Z faces. */
  border(face: 'x' | 'X' | 'z' | 'Z', at: number, outer: Rect, inner: Rect, m: Paint): this {
    const strips: Rect[] = [
      [outer[0], outer[1], outer[2], inner[1]],
      [outer[0], inner[3], outer[2], outer[3]],
      [outer[0], inner[1], inner[0], inner[3]],
      [inner[2], inner[1], outer[2], inner[3]],
    ];
    for (const [u0, v0, u1, v1] of strips) this.panel(face, at, u0, v0, u1, v1, m);
    return this;
  }

  panel(face: 'x' | 'X' | 'z' | 'Z', at: number, u0: number, v0: number, u1: number, v1: number, m: Paint): this {
    if (face === 'x' || face === 'X') return this.box(at, v0, u0, at, v1, u1, m, face);
    return this.box(u0, v0, at, u1, v1, at, m, face);
  }

  /** Rectangular bar between two points; `h` is measured upwards (along x for vertical bars). */
  bar(from: Vec, to: Vec, w: number, h: number, m: Paint, caps = false): this {
    const a = new Vector3(...from);
    const b = new Vector3(...to);
    const [u, v] = basis(new Vector3().subVectors(b, a).normalize());
    const ring = (c: Vector3): Vector3[] =>
      [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([s, t]) =>
        c.clone().addScaledVector(u, (s * h) / 2).addScaledVector(v, (t * w) / 2),
      );
    const low = ring(a);
    const high = ring(b);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      this.polygon([low[i], low[j], high[j], high[i]], m);
    }
    if (caps) this.polygon([...low].reverse(), m).polygon(high, m);
    return this;
  }

  /** Round tube or, with r1 = 0, a cone. Caps: 'a' at the start, 'b' at the end. */
  tube(from: Vec, to: Vec, r0: number, r1: number, sides: number, m: Paint, caps = ''): this {
    const a = new Vector3(...from);
    const b = new Vector3(...to);
    const axis = new Vector3().subVectors(b, a);
    const slope = (r0 - r1) / axis.length();
    const dirs = spokes(axis.normalize(), sides);
    const normals = dirs.map((d) => d.clone().addScaledVector(axis, slope).normalize());
    const low = dirs.map((d) => a.clone().addScaledVector(d, r0));
    const high = dirs.map((d) => b.clone().addScaledVector(d, r1));
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      if (r1 === 0) this.smooth([low[i], low[j], b], [normals[i], normals[j], normals[i]], m);
      else this.smooth([low[i], low[j], high[j], high[i]], [normals[i], normals[j], normals[j], normals[i]], m);
    }
    if (caps.includes('a')) this.polygon([...low].reverse(), m);
    if (caps.includes('b')) this.polygon(high, m);
    return this;
  }

  /** Continuous tube through a list of points, without caps. */
  sweep(path: readonly Vector3[], radius: number, sides: number, m: Paint): this {
    const rings = path.map((p, i) => {
      const next = path[Math.min(i + 1, path.length - 1)];
      const dirs = spokes(new Vector3().subVectors(next, path[Math.max(i - 1, 0)]).normalize(), sides);
      return { dirs, points: dirs.map((d) => p.clone().addScaledVector(d, radius)) };
    });
    for (let k = 0; k < rings.length - 1; k++) {
      const a = rings[k];
      const b = rings[k + 1];
      for (let i = 0; i < sides; i++) {
        const j = (i + 1) % sides;
        this.smooth([a.points[i], a.points[j], b.points[j], b.points[i]], [a.dirs[i], a.dirs[j], b.dirs[j], b.dirs[i]], m);
      }
    }
    return this;
  }

  disc(centre: Vec, normal: Vec, radius: number, sides: number, m: Paint): this {
    const c = new Vector3(...centre);
    return this.polygon(spokes(new Vector3(...normal), sides).map((d) => c.clone().addScaledVector(d, radius)), m);
  }

  /** Flat ring facing `normal`; `rise` lifts the inner edge. */
  ring(centre: Vec, normal: Vec, inner: number, outer: number, rise: number, sides: number, m: Paint): this {
    const c = new Vector3(...centre);
    const n = new Vector3(...normal);
    const dirs = spokes(n, sides);
    for (let i = 0; i < sides; i++) {
      const d = dirs[i];
      const e = dirs[(i + 1) % sides];
      this.polygon(
        [
          c.clone().addScaledVector(d, outer),
          c.clone().addScaledVector(e, outer),
          c.clone().addScaledVector(e, inner).addScaledVector(n, rise),
          c.clone().addScaledVector(d, inner).addScaledVector(n, rise),
        ],
        m,
      );
    }
    return this;
  }

  /** Flat line of a given width facing +Z. */
  stroke(x0: number, y0: number, x1: number, y1: number, width: number, z: number, m: Paint): this {
    const k = width / 2 / Math.hypot(x1 - x0, y1 - y0);
    const px = -(y1 - y0) * k;
    const py = (x1 - x0) * k;
    return this.face([[x0 - px, y0 - py, z], [x1 - px, y1 - py, z], [x1 + px, y1 + py, z], [x0 + px, y0 + py, z]], m);
  }

  build(): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('normal', new Float32BufferAttribute(this.normals, 3));
    geometry.setAttribute('color', new Float32BufferAttribute(this.colors, 3));
    geometry.setAttribute('kit', new Float32BufferAttribute(this.kit, 2));
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    return geometry;
  }
}

/** Two unit vectors with u × v = axis; u points up unless the axis does. */
function basis(axis: Vector3): [Vector3, Vector3] {
  const u = Math.abs(axis.y) > 0.95 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0);
  u.addScaledVector(axis, -u.dot(axis)).normalize();
  return [u, new Vector3().crossVectors(axis, u)];
}

function spokes(axis: Vector3, sides: number): Vector3[] {
  const [u, v] = basis(axis);
  return Array.from({ length: sides }, (_, i) => {
    const t = (i / sides) * Math.PI * 2;
    return new Vector3().addScaledVector(u, Math.cos(t)).addScaledVector(v, Math.sin(t));
  });
}

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

function pipeBracket(b: Builder): void {
  b.tube([0.25, -0.035, 0], [0.25, 0.035, 0], 0.14, 0.14, 8, IRON, 'ab');
  b.box(0.015, -0.025, -0.03, 0.13, 0.025, 0.03, IRON, 'yYzZ');
  b.box(0, -0.09, -0.06, 0.015, 0.09, 0.06, IRON, 'XyYzZ');
  b.box(0.23, -0.03, 0.13, 0.27, 0.03, 0.19, IRON, 'xXyYZ');
}

function acUnit(b: Builder): void {
  const front = 0.43;
  b.box(0.08, -0.3, -0.425, front, 0.28, 0.425, PALE, 'XyzZ');
  b.box(0.07, 0.28, -0.435, front + 0.012, 0.3, 0.435, PALE, 'XyYzZ');
  b.disc([front + 0.012, -0.01, -0.12], [1, 0, 0], 0.225, 12, BLACK);
  b.ring([front + 0.004, -0.01, -0.12], [1, 0, 0], 0.215, 0.255, 0.025, 12, STEEL);
  for (const y of [-0.13, -0.05, 0.03, 0.11]) b.panel('X', front + 0.024, -0.32, y - 0.007, 0.08, y + 0.007, STEEL);
  b.disc([front + 0.03, -0.01, -0.12], [1, 0, 0], 0.055, 6, STEEL);
  for (const y of [-0.12, 0, 0.12]) b.panel('X', front + 0.012, 0.19, y - 0.02, 0.38, y + 0.02, BLACK);
  for (const z of [-0.3, 0.3]) {
    b.box(0, -0.35, z - 0.02, 0.42, -0.3, z + 0.02, IRON, 'XyYzZ');
    b.bar([0, -0.62, z], [0.36, -0.345, z], 0.03, 0.03, IRON);
  }
  const hose: Vec[] = [[0.25, -0.12, 0.42], [0.22, -0.2, 0.52], [0.12, -0.42, 0.52], [0, -0.5, 0.5]];
  b.sweep(hose.map((p) => new Vector3(...p)), 0.022, 5, BLACK);
}

function balcony(b: Builder): void {
  const w = 1.3;
  b.box(0, -0.14, -w, 1, 0, w, CONCRETE, 'XyYzZ');
  const inset = 0.05;
  const x = 1 - inset;
  const z = w - inset;
  for (const [y, size] of [[1.03, 0.045], [0.1, 0.03]]) {
    b.bar([x, y, -z], [x, y, z], size, size, IRON);
    for (const s of [-z, z]) b.bar([0, y, s], [x + size / 2, y, s], size, size, IRON);
  }
  for (const s of [-z, z]) {
    b.bar([x, 0, s], [x, 1.05, s], 0.045, 0.045, IRON);
    for (let i = 0; i < 5; i++) {
      const bx = ((i + 0.5) / 5) * x;
      b.tube([bx, 0.1, s], [bx, 1.02, s], 0.013, 0.013, 3, IRON);
    }
    const c = s * 0.72;
    b.taper(-0.45, [0, c - 0.07, 0.1, c + 0.07], -0.14, [0, c - 0.07, 0.75, c + 0.07], CONCRETE, 'XyzZ');
  }
  for (let i = 1; i <= 17; i++) {
    const bz = lerp(-z, z, i / 18);
    b.tube([x, 0.1, bz], [x, 1.02, bz], 0.013, 0.013, 3, IRON);
  }
}

/** The stair starts on this landing and arrives through the opening of the next one, 3.4 m higher. */
function fireEscape(b: Builder): void {
  const H = 3.4;
  const w = 1.6;
  const out = 1.08;
  const hole: readonly [number, number] = [-0.1, 1.2];
  const slat = (x: number, z0: number, z1: number): void => {
    b.sheet([[x, 0, z0], [x, 0, z1], [x + 0.075, 0, z1], [x + 0.075, 0, z0]], RUST);
  };
  for (let i = 0; i < 4; i++) slat(0.09 + i * 0.12, -w, w);
  for (let i = 0; i < 4; i++) slat(0.57 + i * 0.12, -w, hole[0]);
  for (const x of [0.05, out]) b.bar([x, -0.05, -w], [x, -0.05, w], 0.04, 0.1, IRON);
  for (const z of [-w, hole[0], hole[1], w]) b.bar([0, -0.05, z], [out, -0.05, z], 0.04, 0.09, IRON);
  slat(0.6, hole[1], w);
  slat(0.85, hole[1], w);

  for (const y of [0.55, 1.05]) {
    b.bar([out, y, -w], [out, y, w], 0.035, 0.035, IRON);
    for (const z of [-w, w]) b.bar([0, y, z], [out, y, z], 0.035, 0.035, IRON);
  }
  for (const z of [-w, w]) b.bar([out, 0, z], [out, 1.07, z], 0.05, 0.05, IRON);
  for (let i = 1; i <= 10; i++) {
    const z = lerp(-w, w, i / 11);
    b.tube([out, 0, z], [out, 1.04, z], 0.013, 0.013, 3, IRON);
  }

  const foot = -1.25;
  const head = hole[1] - 0.05;
  for (const x of [0.55, 1]) b.bar([x, 0.02, foot], [x, H - 0.05, head], 0.03, 0.16, IRON);
  for (let i = 1; i <= 11; i++) {
    const t = i / 12;
    const y = H * t;
    const z = lerp(foot, head, t);
    b.sheet([[0.55, y, z - 0.1], [0.55, y, z + 0.1], [1, y, z + 0.1], [1, y, z - 0.1]], RUST);
  }
  b.bar([0.55, 0.9, foot], [0.55, H + 0.8, head], 0.03, 0.03, IRON);
  for (const z of [-1.35, 1.35]) b.bar([0, -0.85, z], [0.95, -0.08, z], 0.04, 0.04, IRON);
}

function louvre(b: Builder): void {
  const [w, h, d] = [0.6, 0.4, 0.15];
  const [iw, ih] = [0.54, 0.34];
  b.box(0, -h, -w, d, h, w, STEEL, 'yYzZ');
  b.border('X', d, [-w, -h, w, h], [-iw, -ih, iw, ih], STEEL);
  b.niche(0.02, -ih, -iw, d, ih, iw, IRON, 'yYzZ');
  b.panel('X', 0.02, -iw, -ih, iw, ih, BLACK);
  for (let i = 0; i < 7; i++) {
    const y = lerp(-ih, ih, (i + 0.2) / 7);
    b.sheet([[0.14, y, iw], [0.14, y, -iw], [0.05, y + 0.075, -iw], [0.05, y + 0.075, iw]], STEEL);
  }
}

function duct(b: Builder): void {
  b.box(0.06, 0, -0.3, 0.51, 3.4, 0.3, STEEL, 'XzZ');
  for (const y of [0, 1.67, 3.34]) b.box(0.04, y, -0.335, 0.545, y + 0.06, 0.335, STEEL, 'XyYzZ');
  for (const z of [-0.36, 0.36]) b.box(0, 2.4, z - 0.03, 0.3, 2.46, z + 0.03, IRON, 'XyYzZ');
}

function awning(b: Builder): void {
  const w = 1.6;
  const d = 1.1;
  const drop = 0.55;
  const cloth = paint(LAYER_OF.plaster, 0.06, 0.1, 0.085);
  const under = paint(LAYER_OF.plaster, 0.035, 0.055, 0.05);
  const trim = paint(LAYER_OF.plaster, 0.22, 0.2, 0.15);
  b.sheet([[0, 0, w], [d, -drop, w], [d, -drop, -w], [0, 0, -w]], cloth, under);
  b.sheet([[0, -drop, w], [d, -drop, w], [0, 0, w]], cloth, under);
  b.sheet([[0, 0, -w], [d, -drop, -w], [0, -drop, -w]], cloth, under);
  b.sheet([[d, -drop - 0.24, w], [d, -drop - 0.24, -w], [d, -drop, -w], [d, -drop, w]], trim, under);
  for (const s of [-1, 1]) {
    const z = s * w;
    const side: Vec[] = [[0, -drop - 0.24, z], [d, -drop - 0.24, z], [d, -drop, z], [0, -drop, z]];
    b.sheet(s > 0 ? side : side.reverse(), trim, under);
  }
  b.bar([d - 0.03, -drop - 0.02, -w], [d - 0.03, -drop - 0.02, w], 0.04, 0.04, IRON);
}

function waterTank(b: Builder): void {
  const leg = 2;
  const wood = paint(LAYER_OF.corrugated, 0.15, 0.125, 0.1);
  const corners: [number, number][] = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
  const at = (i: number, y: number): Vec => {
    const r = lerp(1.2, 1, y / leg);
    return [corners[i % 4][0] * r, y, corners[i % 4][1] * r];
  };
  for (let i = 0; i < 4; i++) {
    b.bar(at(i, 0.015), at(i, leg), 0.13, 0.13, RUST);
    b.tube(at(i, 0.2), at(i + 1, leg - 0.1), 0.025, 0.025, 3, IRON);
    b.tube(at(i + 1, 0.2), at(i, leg - 0.1), 0.025, 0.025, 3, IRON);
  }
  b.tube([0, leg, 0], [0, 2.15, 0], 1.6, 1.6, 12, IRON, 'ab');
  b.tube([0, 2.15, 0], [0, 4.3, 0], 1.48, 1.48, 12, wood);
  for (const y of [2.6, 3.65]) b.tube([0, y, 0], [0, y + 0.07, 0], 1.5, 1.5, 12, IRON);
  b.tube([0, 4.3, 0], [0, 5, 0], 1.5, 0, 12, paint(LAYER_OF.corrugated, 0.1, 0.105, 0.105));
  for (const x of [-0.22, 0.22]) b.tube([x, 0, 1.68], [x, 4.4, 1.68], 0.025, 0.025, 3, IRON);
  for (let i = 0; i < 8; i++) {
    const y = 0.4 + i * 0.52;
    b.sheet([[-0.22, y, 1.68], [0.22, y, 1.68], [0.22, y + 0.035, 1.68], [-0.22, y + 0.035, 1.68]], IRON);
  }
}

function roofUnit(b: Builder): void {
  for (const z of [-0.55, 0.55]) b.box(-1.1, 0, z - 0.08, 1.1, 0.15, z + 0.08, IRON, 'xXzZ');
  b.bevelBox(-1.2, 0.15, -0.8, 1.2, 1.2, 0.8, 0.05, PALE, true);
  for (const x of [-0.58, 0.58]) {
    b.tube([x, 1.2, 0], [x, 1.4, 0], 0.5, 0.47, 10, STEEL, 'b');
    b.disc([x, 1.412, 0], [0, 1, 0], 0.4, 10, BLACK);
  }
  for (const s of [-1, 1]) {
    for (const x of [-0.58, 0.58]) b.panel(s > 0 ? 'Z' : 'z', s * 0.815, x - 0.45, 0.35, x + 0.45, 1, BLACK);
  }
  b.box(1.2, 0.55, -0.3, 1.75, 1.05, 0.3, STEEL, 'XyYzZ');
  b.box(1.3, 0, -0.25, 1.7, 0.55, 0.25, STEEL, 'xXzZ');
}

function antenna(b: Builder): void {
  const top = 4.6;
  const at = (i: number, y: number): Vec => {
    const r = lerp(0.32, 0.1, y / top);
    const t = (i / 3) * Math.PI * 2;
    return [Math.cos(t) * r, y, Math.sin(t) * r];
  };
  for (let i = 0; i < 3; i++) {
    b.tube(at(i, 0.01), at(i, top), 0.022, 0.018, 3, IRON);
    for (let k = 0; k < 3; k++) {
      const p = at(i + k, k * 1.5 + 0.1);
      const q = at(i + k + 1, k * 1.5 + 1.5);
      b.sheet([p, [p[0], p[1] + 0.05, p[2]], [q[0], q[1] + 0.05, q[2]], q], IRON);
    }
  }
  b.tube([0, top - 0.3, 0], [0, 6.9, 0], 0.03, 0.012, 3, IRON);
  b.tube([-0.7, 5, 0], [0.7, 5, 0], 0.016, 0.016, 3, IRON);
  b.box(-0.05, 6.88, -0.05, 0.05, 7, 0.05, light(1, 0.06, 0.03, 3));
}

function roofHut(b: Builder): void {
  const wall = paint(LAYER_OF.plaster, 0.2, 0.19, 0.17);
  b.box(-1.5, 0, -1.3, 1.5, 3.3, 1.3, wall, 'xXzZ');
  b.box(-1.62, 3.3, -1.42, 1.62, 3.5, 1.42, CONCRETE);
  b.box(-0.95, 0, 1.3, 0.15, 2.25, 1.36, IRON, 'xXyYZ');
  b.panel('Z', 1.375, -0.86, 0.12, 0.06, 2.16, NAVY);
  b.box(0.55, 1.7, 1.3, 1.15, 2.2, 1.38, STEEL, 'xXyYZ');
  b.box(-1.05, 0, 1.36, 0.25, 0.12, 1.7, CONCRETE, 'xXYZ');
}

function lamp(b: Builder): void {
  const [hx, hy] = LAMP_HEAD;
  b.bevelBox(-0.19, 0, -0.19, 0.19, 0.9, 0.19, 0.06, COPPER);
  b.tube([0, 0.9, 0], [0, 6.6, 0], 0.115, 0.075, 8, COPPER);
  b.tube([0, 1.2, 0], [0, 1.36, 0], 0.145, 0.145, 6, VERDIGRIS, 'ab');
  // The neck swings out in one curve and carries a ring of light.
  const neck = Array.from({ length: 6 }, (_, i) => {
    const a = (i / 5) * Math.PI * 0.5;
    return new Vector3((hx + 0.62) * (1 - Math.cos(a)), 6.55 + (hy + 0.12 - 6.55) * Math.sin(a), 0);
  });
  b.sweep(neck, 0.06, 4, COPPER);
  b.bar([hx + 0.62, hy + 0.12, 0], [hx - 0.62, hy + 0.12, 0], 0.06, 0.05, COPPER);
  b.ring([hx, hy + 0.09, 0], [0, 1, 0], 0.36, 0.66, 0, 10, COPPER);
  b.tube([hx, hy, 0], [hx, hy + 0.09, 0], 0.66, 0.66, 10, COPPER);
  b.ring([hx, hy, 0], [0, -1, 0], 0.36, 0.66, 0, 10, light(...PEARL, 9));
}

/** Kerb post: a slim copper stem with a band of light under a wide cap. */
function bollard(b: Builder): void {
  b.tube([0, 0, 0], [0, 0.62, 0], 0.095, 0.07, 6, COPPER);
  b.tube([0, 0.62, 0], [0, 0.72, 0], 0.075, 0.075, 6, light(...PEARL, 4));
  b.tube([0, 0.72, 0], [0, 0.8, 0], 0.16, 0.04, 6, VERDIGRIS, 'b');
}

type Moon = 'ring' | 'half' | 'full';
/**
 * The three lanes from left to right: slow, middle, fast. A hollow, a half and a full moon in three colours,
 * so that they can be told apart by shape alone and by colour alone.
 */
const LANE_MOONS: readonly (readonly [number, Moon, Paint])[] = [
  [-4, 'ring', light(0.24, 0.45, 1, 3.4)],
  [0, 'half', light(1, 0.9, 0.74, 1.9)],
  [4, 'full', light(1, 0.5, 0.04, 2.2)],
];

/** A lit moon on a dark disc, facing +Z. */
function moon(b: Builder, x: number, y: number, z: number, radius: number, phase: Moon, m: Paint): void {
  const r = radius * 0.8;
  if (phase === 'full') b.disc([x, y, z], [0, 0, 1], r, 16, m);
  else if (phase === 'ring') b.ring([x, y, z], [0, 0, 1], r * 0.7, r, 0, 16, m);
  else b.face(Array.from({ length: 9 }, (_, i): Vec => [x + Math.cos(Math.PI * (1 + i / 8)) * r, y + Math.sin(Math.PI * (1 + i / 8)) * r, z]), m);
}

/** A shallow copper arch over the road, with one disc hanging above each lane. */
function gantry(b: Builder, signals = true): void {
  const reach = 7;
  const rise = (x: number): number => 6.45 + 1.05 * (1 - (x / reach) ** 2);
  const bays = 8;
  const curve = (z: number, dy: number): Vector3[] =>
    Array.from({ length: bays + 1 }, (_, i) => new Vector3(lerp(-reach, reach, i / bays), rise(lerp(-reach, reach, i / bays)) + dy, z));
  for (const z of [-0.24, 0.24]) b.sweep(curve(z, 0), 0.075, 4, COPPER);
  b.sweep(curve(0, 0.42), 0.05, 4, VERDIGRIS);
  for (let i = 0; i <= bays; i++) {
    const x = lerp(-reach, reach, i / bays);
    const y = rise(x);
    b.bar([x, y, -0.24], [x, y, 0.24], 0.05, 0.05, COPPER);
    for (const z of [-0.24, 0.24]) b.bar([x, y, z], [x, y + 0.42, 0], 0.035, 0.035, COPPER);
  }
  for (const s of [-1, 1]) {
    const x = s * reach;
    b.tube([x, 0.15, 0], [x, 6.95, 0], 0.17, 0.11, 8, COPPER, 'b');
    b.tube([x, 0.15, 0], [x, 0.55, 0], 0.27, 0.2, 8, VERDIGRIS, 'b');
    b.bar([x, 5.9, 0], [x - s * 1.1, rise(x - s * 1.1), 0], 0.07, 0.07, COPPER);
  }
  if (!signals) return;
  for (const [x, phase, m] of LANE_MOONS) {
    const [y, r] = [6.2, 0.62];
    b.bar([x, y + r - 0.04, 0.3], [x, rise(x), 0.2], 0.06, 0.05, COPPER);
    b.tube([x, y, 0.22], [x, y, 0.36], r, r, 16, COPPER);
    b.disc([x, y, 0.36], [0, 0, 1], r, 16, BLACK);
    b.disc([x, y, 0.22], [0, 0, -1], r, 16, IRON);
    moon(b, x, y, 0.372, r, phase, m);
  }
}

function footbridge(b: Builder): void {
  const w = 10.5;
  const face = 1.55;
  const bays = 7;
  const sill = 10.45;
  const lintel = 11.75;
  b.box(-w, 9.3, -face, w, 12.35, face, PANELS);
  b.box(-w, 12.35, -1.7, w, 12.6, 1.7, CONCRETE);
  for (let i = 0; i < bays; i++) {
    const x = lerp(-w, w, (i + 0.5) / bays);
    b.box(x - 0.14, 9, -1.42, x + 0.14, 9.3, 1.42, IRON, 'xXyzZ');
  }
  // Brightness per bay, so the row does not read as one flat strip.
  const lit = [0.9, 1.2, 1.2, 0.25, 1.05, 1.2, 0.7];
  for (const s of [-1, 1]) {
    const f = s > 0 ? 'Z' : 'z';
    const slab = (x0: number, y0: number, x1: number, y1: number, from: number, to: number, m: Paint, sides: string): void => {
      b.box(x0, y0, Math.min(s * from, s * to), x1, y1, Math.max(s * from, s * to), m, sides + f);
    };
    slab(-w, 9, w, 9.5, 1.42, 1.7, IRON, s > 0 ? 'xXyYz' : 'xXyYZ');
    slab(-w, 9.53, w, 9.6, face, 1.66, light(...PEARL, 5), 'yY');
    slab(-w, sill - 0.12, w, sill, face, 1.66, CONCRETE, 'yY');
    slab(-w, lintel - 0.42, w, lintel - 0.36, face, 1.6, IRON, 'yY');
    for (let i = 0; i < bays; i++) {
      const x0 = lerp(-w, w, i / bays);
      const x1 = lerp(-w, w, (i + 1) / bays);
      const bay = i % 2 ? light(1, 0.7, 0.38, lit[i]) : light(1, 0.78, 0.5, lit[i]);
      b.panel(f, s * (face + 0.015), x0 + 0.15, sill, x1 - 0.15, lintel, bay);
      for (const t of [1 / 3, 2 / 3]) {
        const x = lerp(x0, x1, t);
        slab(x - 0.035, sill, x + 0.035, lintel, face, 1.61, IRON, 'xX');
      }
    }
    for (let i = 0; i <= bays; i++) {
      const x = lerp(-w + 0.15, w - 0.15, i / bays);
      slab(x - 0.15, 9.6, x + 0.15, 12.35, face, 1.68, PANELS, 'xX');
    }
  }
}

function cables(b: Builder): void {
  const rubber = paint(METAL, 0.02, 0.021, 0.022);
  const lines = [[0.6, -0.12], [0.95, 0.1], [1.4, -0.02], [2, 0.2]];
  for (const [sag, z] of lines) {
    const path = Array.from({ length: 15 }, (_, i) => {
      const t = i / 14;
      return new Vector3(lerp(-10, 10, t), -4 * sag * t * (1 - t), z * Math.sin(t * Math.PI));
    });
    b.sweep(path, 0.035, 3, rubber);
  }
}

function bin(b: Builder): void {
  b.tube([0, 0, 0], [0, 0.08, 0], 0.2, 0.2, 10, BLACK);
  b.tube([0, 0.08, 0], [0, 0.82, 0], 0.23, 0.27, 10, NAVY);
  b.tube([0, 0.82, 0], [0, 0.88, 0], 0.29, 0.29, 10, STEEL);
  b.tube([0, 0.88, 0], [0, 1.02, 0], 0.29, 0, 10, NAVY);
  for (const f of ['x', 'X'] as const) b.panel(f, f === 'x' ? -0.272 : 0.272, -0.08, 0.64, 0.08, 0.76, BLACK);
}

function cabinet(b: Builder): void {
  b.box(-0.21, 0, -0.46, 0.21, 0.1, 0.46, CONCRETE, 'xXzZ');
  b.bevelBox(-0.23, 0.1, -0.5, 0.23, 1.3, 0.5, 0.04, NAVY);
  for (const s of [-1, 1]) {
    const z = s * 0.235;
    b.box(-0.25, 0.17, z - 0.215, -0.23, 1.2, z + 0.215, NAVY, 'xyYzZ');
    for (const y of [0.98, 1.04, 1.1]) b.panel('x', -0.264, z - 0.14, y - 0.015, z + 0.14, y + 0.015, BLACK);
  }
  b.box(-0.28, 0.62, 0.05, -0.25, 0.78, 0.08, STEEL, 'xyYzZ');
}

function standpipe(b: Builder): void {
  const red = paint(METAL, 0.2, 0.045, 0.03);
  b.tube([0, 0, 0], [0, 0.07, 0], 0.18, 0.18, 7, IRON, 'b');
  b.tube([0, 0.07, 0], [0, 0.68, 0], 0.115, 0.115, 7, red);
  b.tube([0, 0.68, 0], [0, 0.84, 0], 0.15, 0, 7, red);
  for (const s of [-1, 1]) b.tube([0, 0.5, s * 0.08], [0, 0.5, s * 0.22], 0.065, 0.065, 5, STEEL, 'b');
  b.tube([0, 0.78, 0], [0, 0.88, 0], 0.045, 0.04, 4, STEEL, 'b');
}

function newsbox(b: Builder): void {
  const blue = paint(METAL, 0.05, 0.085, 0.11);
  b.box(-0.2, 0, -0.2, 0.2, 0.04, 0.2, IRON, 'xXYzZ');
  b.box(-0.07, 0.04, -0.07, 0.07, 0.35, 0.07, IRON, 'xXzZ');
  b.bevelBox(-0.21, 0.35, -0.24, 0.21, 1.1, 0.24, 0.05, blue, true);
  b.border('x', -0.225, [-0.2, 0.5, 0.2, 0.92], [-0.165, 0.535, 0.165, 0.885], STEEL);
  b.panel('x', -0.222, -0.165, 0.535, 0.165, 0.885, GLASS);
  b.box(-0.26, 0.94, -0.12, -0.21, 0.98, 0.12, STEEL, 'xyYzZ');
  b.box(-0.12, 1.1, 0.02, 0.1, 1.24, 0.18, IRON, 'xXYzZ');
}

function dumpster(b: Builder): void {
  const rim = 1.05;
  b.taper(0, [-0.42, -0.8, 0.42, 0.8], rim, [-0.52, -0.87, 0.52, 0.87], OXBLOOD, 'xXzZ');
  b.box(-0.56, rim, -0.9, 0.56, rim + 0.07, 0.9, OXBLOOD, 'xXzZ');
  const lid = paint(METAL, 0.03, 0.035, 0.035);
  for (const s of [-1, 1]) {
    const z0 = s < 0 ? -0.89 : 0.015;
    const z1 = s < 0 ? -0.015 : 0.89;
    const [x0, x1, y, h] = [-0.57, 0.55, rim + 0.07, 0.05];
    b.face([[x0, y, z0], [x0, y, z1], [x0, y + h, z1], [x0, y + h, z0]], lid);
    b.face([[x0, y + h, z0], [x0, y + h, z1], [x1, y + h + 0.16, z1], [x1, y + h + 0.16, z0]], lid);
    b.face([[x1, y, z1], [x1, y, z0], [x1, y + h + 0.16, z0], [x1, y + h + 0.16, z1]], lid);
    b.face([[x0, y, z1], [x1, y, z1], [x1, y + h + 0.16, z1], [x0, y + h, z1]], lid);
    b.face([[x1, y, z0], [x0, y, z0], [x0, y + h, z0], [x1, y + h + 0.16, z0]], lid);
    b.box(-0.22, 0.62, s < 0 ? -0.98 : 0.8, 0.22, 0.76, s < 0 ? -0.8 : 0.98, IRON, s < 0 ? 'xXYz' : 'xXYZ');
  }
  b.box(-0.55, 0.12, -0.05, -0.42, rim, 0.05, OXBLOOD, 'xzZ');
}

function barrier(b: Builder): void {
  const orange = paint(METAL, 0.42, 0.13, 0.03);
  const white = paint(METAL, 0.42, 0.42, 0.4);
  const [y0, y1, d, slant, stripes] = [0.72, 0.98, 0.04, 0.2, 8];
  const clamp = (x: number): number => Math.min(1, Math.max(-1, x));
  const edge = (i: number): number => lerp(-1 - slant, 1, i / stripes);
  for (let i = 0; i < stripes; i++) {
    const [l0, r0] = [clamp(edge(i)), i === stripes - 1 ? 1 : clamp(edge(i + 1))];
    const [l1, r1] = [i === 0 ? -1 : clamp(edge(i) + slant), clamp(edge(i + 1) + slant)];
    const m = i % 2 ? white : orange;
    b.face([[l0, y0, d], [r0, y0, d], [r1, y1, d], [l1, y1, d]], m);
    b.face([[r0, y0, -d], [l0, y0, -d], [l1, y1, -d], [r1, y1, -d]], m);
  }
  b.box(-1, y0, -d, 1, y1, d, white, 'xXyY');
  b.bar([-0.8, 0.38, 0], [0.8, 0.38, 0], 0.03, 0.1, white);
  for (const x of [-0.8, 0.8]) {
    b.tube([x, 0.05, 0], [x, 1, 0], 0.035, 0.035, 3, IRON);
    b.box(x - 0.09, 0, -0.32, x + 0.09, 0.09, 0.32, BLACK, 'xXYzZ');
  }
  b.box(0.7, y1, -0.05, 0.88, y1 + 0.19, 0.05, light(1, 0.5, 0.12, 4), 'xXYzZ');
}

/** A round poster column with a lit drum and a copper dome. */
function adPanel(b: Builder): void {
  const glass = light(1, 0.88, 0.7, 0.9);
  const [ink, red, blue] = [paint(METAL, 0.05, 0.055, 0.06), paint(METAL, 0.34, 0.05, 0.03), paint(METAL, 0.04, 0.09, 0.26)];
  b.tube([0, 0, 0], [0, 0.42, 0], 0.62, 0.55, 12, IRON, 'b');
  b.tube([0, 0.42, 0], [0, 2.3, 0], 0.5, 0.5, 12, glass);
  b.tube([0, 2.3, 0], [0, 2.44, 0], 0.62, 0.62, 12, VERDIGRIS, 'a');
  b.tube([0, 2.44, 0], [0, 2.86, 0], 0.62, 0.12, 12, COPPER, 'b');
  // Posters: a disc or a wave under a line of print, on the sides that face the traffic.
  for (const s of [-1, 1]) {
    const f = s > 0 ? 'Z' : 'z';
    b.disc([0, 1.62, s * 0.51], [0, 0, s], 0.27, 12, s > 0 ? red : blue);
    b.panel(f, s * 0.51, -0.28, 1.02, 0.28, 1.12, ink);
    b.panel(f, s * 0.51, -0.28, 0.82, 0.08, 0.89, ink);
  }
}

function shelter(b: Builder): void {
  const w = 2;
  const back = 0.68;
  b.box(-0.75, 2.5, -w, 0.75, 2.6, w, IRON);
  b.box(-0.78, 2.44, -w, -0.75, 2.66, w, STEEL, 'xXyYzZ');
  b.box(-0.6, 2.45, -1.75, -0.5, 2.5, 1.75, light(...PEARL, 4), 'xXyzZ');
  for (const z of [-w + 0.06, w - 0.06]) {
    b.box(-0.68, 0, z - 0.04, -0.6, 2.5, z + 0.04, IRON, 'xXzZ');
    b.sheet([[-0.1, 0.25, z], [back, 0.25, z], [back, 2.3, z], [-0.1, 2.3, z]], GLASS);
  }
  const posts = [-w + 0.06, -0.65, 0.65, w - 0.06];
  for (const z of posts) b.box(back - 0.04, 0, z - 0.04, back + 0.04, 2.5, z + 0.04, IRON, 'xXzZ');
  for (const y of [0.25, 2.3]) b.bar([back, y, -w + 0.06], [back, y, w - 0.06], 0.05, 0.05, IRON);
  for (let i = 0; i < 3; i++) {
    const [z0, z1] = [posts[i] + 0.04, posts[i + 1] - 0.04];
    b.sheet([[back, 0.25, z0], [back, 0.25, z1], [back, 2.3, z1], [back, 2.3, z0]], GLASS);
  }
  b.box(0.2, 0.45, -1.5, 0.56, 0.51, 0.7, paint(METAL, 0.16, 0.1, 0.06));
  for (const z of [-1.25, 0.45]) b.box(0.32, 0, z - 0.04, 0.42, 0.45, z + 0.04, IRON, 'xXzZ');
  b.box(back - 0.09, 1, 0.95, back - 0.03, 1.95, 1.6, PALE, 'xyYzZ');
}

function kiosk(b: Builder): void {
  const [x, z] = [0.95, 1.15];
  const [y0, y1, top] = [1, 2, 2.25];
  const open = 1;
  const deep = -0.3;
  b.box(-x - 0.03, 0, -z - 0.03, x + 0.03, 0.12, z + 0.03, IRON, 'xXYzZ');
  b.box(-x, 0.12, -z, x, top, z, NAVY, 'XzZ');
  b.border('x', -x, [-z, 0.12, z, top], [-open, y0, open, y1], NAVY);
  b.niche(-x, y0, -open, deep, y1, open, light(1, 0.66, 0.34, 0.4), 'yYzZ');
  b.panel('x', deep, -open, y0, open, y1, light(1, 0.72, 0.4, 1.5));
  b.box(-1.15, y0 - 0.05, -1.05, -x, y0 + 0.01, 1.05, STEEL, 'xyYzZ');

  const goods = [
    paint(METAL, 0.2, 0.05, 0.035),
    paint(METAL, 0.05, 0.08, 0.1),
    paint(METAL, 0.24, 0.2, 0.12),
    paint(METAL, 0.06, 0.1, 0.06),
  ];
  for (let s = 0; s < 3; s++) {
    const y = 1.12 + s * 0.29;
    b.box(-0.52, y, -open, deep, y + 0.025, open, IRON, 'xyY');
    for (let i = 0; i < 4; i++) {
      const c = -0.78 + i * 0.5 + ((s * 7 + i * 3) % 5) * 0.03;
      const w = 0.09 + ((s + i * 2) % 3) * 0.035;
      b.box(-0.48, y + 0.025, c - w, -0.34, y + 0.14 + ((s * 2 + i) % 3) * 0.03, c + w, goods[(s + i) % 4], 'xzZ');
    }
  }
  for (const [c, w] of [[-0.7, 0.2], [0.05, 0.14], [0.65, 0.24]]) {
    b.box(-1.1, y0 + 0.01, c - w, -0.9, y0 + 0.07, c + w, goods[c > 0 ? 2 : 1], 'xYzZ');
  }

  const cloth = paint(LAYER_OF.plaster, 0.16, 0.05, 0.04);
  const [out, high, low] = [-1.65, 2.2, 1.98];
  b.sheet([[-x, high, -z], [out, low, -z], [out, low, z], [-x, high, z]], cloth);
  b.sheet([[out, low - 0.13, -z], [out, low - 0.13, z], [out, low, z], [out, low, -z]], cloth);
  for (const s of [-z, z]) b.sheet([[out, low, s], [-x, low, s], [-x, high, s]], cloth);
  b.box(-1, top, -1.2, 1, 2.35, 1.2, IRON);
  b.box(-0.8, 2.35, -0.95, -0.55, 2.7, 0.95, PALE, 'xXYzZ');
  for (const s of [-1, 1]) b.panel(s > 0 ? 'Z' : 'z', s * (z + 0.015), -0.6, 0.5, 0.6, 1.9, OXBLOOD);
}

function treePlanter(b: Builder): void {
  const bark = paint(LAYER_OF.stone, 0.09, 0.075, 0.06);
  const soil = paint(LAYER_OF.concrete, 0.04, 0.033, 0.027);
  const h = 0.55;
  b.taper(0, [-0.55, -0.55, 0.55, 0.55], h, [-0.65, -0.65, 0.65, 0.65], CONCRETE, 'xXzZ');
  const [o, i] = [0.65, 0.55];
  b.box(-o, h, -o, o, h, -i, CONCRETE, 'Y').box(-o, h, i, o, h, o, CONCRETE, 'Y');
  b.box(-o, h, -i, -i, h, i, CONCRETE, 'Y').box(i, h, -i, o, h, i, CONCRETE, 'Y');
  b.niche(-i, h - 0.08, -i, i, h, i, CONCRETE, 'xXzZ');
  b.box(-i, h - 0.08, -i, i, h - 0.08, i, soil, 'Y');

  let state = 20077;
  const random = (): number => (state = (state * 16807) % 2147483647) / 2147483647;
  const grow = (from: Vector3, dir: Vector3, length: number, radius: number, depth: number): void => {
    const to = from.clone().addScaledVector(dir, length);
    b.tube(from.toArray(), to.toArray(), radius, depth ? radius * 0.6 : 0.005, 3, bark);
    if (!depth) return;
    const turn = random() * Math.PI;
    for (const s of [0, Math.PI]) {
      const side = new Vector3(Math.cos(turn + s), 0.25, Math.sin(turn + s));
      const next = dir.clone().addScaledVector(side, 0.35 + random() * 0.3).normalize();
      grow(to, next, length * (0.65 + random() * 0.2), radius * 0.6, depth - 1);
    }
  };
  const fork = new Vector3(0.05, 2, 0.03);
  b.tube([0, h - 0.08, 0], fork.toArray(), 0.085, 0.06, 5, bark);
  for (let k = 0; k < 5; k++) {
    const t = k * 1.6 + random() * 0.5;
    const spread = k === 0 ? 0.06 : 0.5 + random() * 0.2;
    const dir = new Vector3(Math.cos(t) * spread, 1, Math.sin(t) * spread).normalize();
    grow(fork, dir, k === 0 ? 1.35 : 1.05 + random() * 0.2, k === 0 ? 0.05 : 0.038, 2);
  }
}

/** Kerb-side parts are 4 m modules along z that join end to end; the road is towards -X. */
const MODULE = 4;

function guardRail(b: Builder): void {
  const reflector = light(...PEARL, 1.6);
  for (const y of [0.98, 0.62]) b.bar([0, y, -MODULE / 2], [0, y, MODULE / 2], 0.05, 0.07, STEEL);
  b.box(-0.05, 0, -0.04, 0.05, 1.06, 0.04, STEEL, 'xXYzZ');
  b.box(-0.04, 0.72, 0.042, 0.04, 0.88, 0.05, reflector, 'xZ');
  b.bar([0, 0.12, -MODULE / 2], [0, 0.12, MODULE / 2], 0.03, 0.03, IRON);
}

function jersey(b: Builder): void {
  const end = MODULE / 2 - 0.03;
  b.taper(0, [-0.3, -end, 0.3, end], 0.25, [-0.17, -end, 0.17, end], CONCRETE, 'xXzZ');
  b.taper(0.25, [-0.17, -end, 0.17, end], 0.85, [-0.09, -end, 0.09, end], CONCRETE, 'xXzZY');
  // A reflector post on every block gives the row its rhythm.
  b.box(-0.05, 0.85, -0.03, 0.05, 1.12, 0.03, BLACK, 'xXYzZ');
  b.box(-0.06, 0.95, -0.035, 0.06, 1.1, 0.035, light(1, 0.45, 0.1, 3), 'xXzZ');
}

function hoarding(b: Builder): void {
  const board = paint(LAYER_OF.paintedMetal, 0.1, 0.12, 0.13);
  const white = paint(METAL, 0.42, 0.42, 0.4);
  const red = paint(METAL, 0.34, 0.05, 0.03);
  const half = MODULE / 2;
  b.box(-0.03, 0.06, -half, 0.03, 2.3, half, board, 'xXY');
  for (const z of [-half + 0.06, 0]) b.box(-0.09, 0, z - 0.05, -0.03, 2.4, z + 0.05, STEEL, 'xYzZ');
  // Slanted warning blocks along the board.
  for (const [z, m] of [[-half, red], [0, white]] as const) {
    b.face([[-0.035, 0.95, z], [-0.035, 0.95, z + 2], [-0.035, 1.25, z + 2], [-0.035, 1.25, z]], m);
  }
  b.bar([0.03, 0.1, half - 0.1], [0.9, 0.05, half - 0.1], 0.06, 0.06, IRON);
  b.box(-0.09, 2.4, -0.08, 0.05, 2.56, 0.08, light(1, 0.42, 0.08, 4), 'xXYzZ');
}

function cone(b: Builder): void {
  const orange = paint(METAL, 0.42, 0.1, 0.02);
  const white = paint(METAL, 0.45, 0.45, 0.43);
  b.box(-0.19, 0, -0.19, 0.19, 0.04, 0.19, BLACK, 'xXYzZ');
  b.tube([0, 0.04, 0], [0, 0.3, 0], 0.14, 0.095, 8, orange);
  b.tube([0, 0.3, 0], [0, 0.48, 0], 0.095, 0.065, 8, white);
  b.tube([0, 0.48, 0], [0, 0.74, 0], 0.065, 0.025, 8, orange, 'b');
}

/** Service pipes crossing the street in a light truss. */
function pipeBridge(b: Builder): void {
  const [w, y] = [10.5, 8.2];
  for (const [dy, dz, r] of [[0.45, -0.35, 0.26], [0.4, 0.3, 0.2], [0.95, 0, 0.14]] as const) {
    b.tube([-w, y + dy, dz], [w, y + dy, dz], r, r, 8, dz === 0 ? RUST : STEEL);
  }
  for (const z of [-0.7, 0.7]) {
    b.bar([-w, y, z], [w, y, z], 0.1, 0.16, IRON);
    b.bar([-w, y + 1.3, z], [w, y + 1.3, z], 0.1, 0.12, IRON);
    for (let i = 0; i < 10; i++) {
      const x = -w + i * (w / 5);
      const up = i % 2;
      b.bar([x, y + (up ? 1.3 : 0), z], [x + w / 5, y + (up ? 0 : 1.3), z], 0.06, 0.08, IRON);
    }
  }
  for (let i = 0; i <= 5; i++) b.bar([-w + i * (w / 2.5), y, -0.7], [-w + i * (w / 2.5), y, 0.7], 0.1, 0.12, IRON);
}

/** A sagging cable with small bulbs. */
function lightString(b: Builder): void {
  const at = (t: number): Vector3 => new Vector3(-10 + 20 * t, -1.1 * 4 * t * (1 - t), 0);
  b.sweep(Array.from({ length: 13 }, (_, i) => at(i / 12)), 0.02, 3, BLACK);
  for (let i = 1; i < 12; i++) {
    const p = at(i / 12);
    b.box(p.x - 0.07, p.y - 0.2, -0.07, p.x + 0.07, p.y - 0.04, 0.07, light(...PEARL, 6), 'xXyzZ');
  }
}


/** One 8 m length of tunnel, seen from within. */
function tunnelSection(b: Builder): void {
  const h = TUNNEL.section / 2;
  const { wall, spring, crown, crownHalf, lampX, lampY } = TUNNEL;
  const tile = paint(LAYER_OF.stone, 0.3, 0.31, 0.29);
  const band = paint(METAL, 0.3, 0.14, 0.03);
  const dark = paint(LAYER_OF.concrete, 0.1, 0.1, 0.1);
  const pearl = light(...PEARL, 7);
  for (const s of [-1, 1]) {
    // Points run so that every face looks into the tunnel.
    const strip = (x0: number, y0: number, x1: number, y1: number, m: Paint, z0 = -h, z1 = h): void => {
      const p: Vec[] = [[s * x0, y0, z1], [s * x0, y0, z0], [s * x1, y1, z0], [s * x1, y1, z1]];
      b.face(s > 0 ? p.reverse() : p, m);
    };
    strip(wall, 0.1, wall, 0.9, dark);
    strip(wall, 0.9, wall, 1.1, band);
    strip(wall, 1.1, wall, 3.6, tile);
    strip(wall, 3.6, wall, spring, dark);
    strip(wall, spring, crownHalf, crown, dark);
    strip(crownHalf, crown, 0, crown, dark);
    // Rib at the start of the section.
    const [r0, r1] = [-h, -h + 0.45];
    const d = 0.28;
    strip(wall - d, 0.1, wall - d, spring - 0.1, PANELS, r0, r1);
    strip(wall - d, spring - 0.1, crownHalf - 0.12, crown - d, PANELS, r0, r1);
    strip(crownHalf - 0.12, crown - d, 0, crown - d, PANELS, r0, r1);
    const front: Vec[] = [
      [s * (wall - d), 0.1, r1], [s * wall, 0.1, r1], [s * wall, spring, r1], [s * (wall - d), spring - 0.1, r1],
    ];
    b.face(s > 0 ? front : front.reverse(), PANELS);
    const haunch: Vec[] = [
      [s * (wall - d), spring - 0.1, r1], [s * wall, spring, r1], [s * crownHalf, crown, r1], [s * (crownHalf - 0.12), crown - d, r1],
    ];
    b.face(s > 0 ? haunch : haunch.reverse(), PANELS);
    const top: Vec[] = [[s * (crownHalf - 0.12), crown - d, r1], [s * crownHalf, crown, r1], [0, crown, r1], [0, crown - d, r1]];
    b.face(s > 0 ? top : top.reverse(), PANELS);
    // Lamp, cable tray, pipe and a marker light above the walkway.
    b.box(s * lampX - 0.2, lampY, -1.7, s * lampX + 0.2, crown, 1.7, IRON, 'xXzZ');
    b.box(s * lampX - 0.15, lampY - 0.03, -1.6, s * lampX + 0.15, lampY, 1.6, pearl, 'xXyzZ');
    const tray = [s * (wall - 0.32), s * wall].sort((p, q) => p - q);
    b.box(tray[0], 3.95, -h, tray[1], 4.03, h, STEEL, s > 0 ? 'xyY' : 'XyY');
    b.tube([s * (wall - 0.16), 4.35, -h], [s * (wall - 0.16), 4.35, h], 0.09, 0.09, 6, RUST);
    const x = s * (wall - 0.03);
    b.box(Math.min(x, s * wall), 0.62, 1.7, Math.max(x, s * wall), 0.74, 2.3, light(...PEARL, 4), s > 0 ? 'xyYzZ' : 'XyYzZ');
  }
}

/** The mouth of a tunnel, facing +Z. */
function tunnelPortal(b: Builder): void {
  const { wall, spring, crown, crownHalf } = TUNNEL;
  const [outer, top, d] = [22, 9.4, 0.5];
  const yellow = paint(METAL, 0.42, 0.27, 0.03);
  for (const s of [-1, 1]) {
    const face = (points: Vec[], m: Paint): void => {
      b.face(s > 0 ? points : points.reverse(), m);
    };
    face([[s * wall, 0, d], [s * outer, 0, d], [s * outer, top, d], [s * wall, top, d]], CONCRETE);
    face([[s * crownHalf, crown, d], [s * wall, spring, d], [s * wall, top, d], [s * crownHalf, top, d]], CONCRETE);
    face([[0, crown, d], [s * crownHalf, crown, d], [s * crownHalf, top, d], [0, top, d]], CONCRETE);
    // Thickness of the mouth.
    const reveal = (x0: number, y0: number, x1: number, y1: number): void =>
      face([[s * x0, y0, d], [s * x1, y1, d], [s * x1, y1, -0.1], [s * x0, y0, -0.1]], CONCRETE);
    reveal(wall, 0, wall, spring);
    reveal(wall, spring, crownHalf, crown);
    reveal(crownHalf, crown, 0, crown);
    // Hazard blocks beside the mouth.
    for (let i = 0; i < 5; i++) {
      const y = 0.2 + i * 0.85;
      face([[s * (wall + 0.1), y, d + 0.02], [s * (wall + 0.6), y, d + 0.02], [s * (wall + 0.6), y + 0.42, d + 0.02], [s * (wall + 0.1), y + 0.42, d + 0.02]], yellow);
    }
    b.box(s * 9.6 - 0.1, 0, d, s * 9.6 + 0.1, top, d + 0.35, CONCRETE, 'xXZ');
    b.box(s * 13 - 0.4, 0, d, s * 13 + 0.4, top, d + 0.5, CONCRETE, 'xXZ');
  }
  b.box(-outer, top - 0.5, d, outer, top, d + 0.6, CONCRETE, 'yYZ');
  b.box(-wall, crown + 0.35, d, wall, crown + 0.47, d + 0.08, light(...PEARL, 5), 'yYZ');
}

/** Green arrows over the lanes. */
/** The same moons over the lanes of a tunnel. */
function laneSignal(b: Builder): void {
  for (const [x, phase, m] of LANE_MOONS) {
    const [y, r] = [6.05, 0.46];
    b.tube([x, y, -0.06], [x, y, 0.1], r, r, 14, COPPER);
    b.disc([x, y, 0.1], [0, 0, 1], r, 14, BLACK);
    b.disc([x, y, -0.06], [0, 0, -1], r, 14, IRON);
    b.box(x - 0.04, y + r - 0.02, -0.04, x + 0.04, 6.7, 0.04, IRON, 'xXzZ');
    moon(b, x, y, 0.112, r, phase, m);
  }
}

/** Way out of the tunnel, on a wall facing +X: a door in a pale surround under a lit sign. */
function exitDoor(b: Builder): void {
  const surround = paint(LAYER_OF.panels, 0.34, 0.36, 0.33);
  const green = paint(METAL, 0.03, 0.11, 0.12);
  const mint = light(0.5, 0.95, 0.9, 3);
  for (const s of [-1, 1]) b.box(0, 0.12, s * 1.5 - 0.45, 0.14, 3, s * 1.5 + 0.45, surround, 'XYzZ');
  b.box(0, 2.45, -1.05, 0.14, 3, 1.05, surround, 'XYy');
  b.box(0, 0.12, -1.05, 0.05, 2.45, 1.05, green, 'X');
  b.box(0.05, 1.05, -0.9, 0.11, 1.13, 0.9, STEEL, 'XYy');
  b.box(0.14, 2.52, -1.05, 0.17, 2.6, 1.05, mint, 'XYyzZ');
  // Sticks out from the wall, so that drivers can read it.
  b.box(0.1, 3.02, -0.07, 1, 3.78, 0.07, green, 'XYyzZ');
  // An open arch and an arrow into it.
  const arch = Array.from({ length: 9 }, (_, i) => [0.72 + Math.cos((i / 8) * Math.PI) * 0.17, 3.45 + Math.sin((i / 8) * Math.PI) * 0.2] as const);
  for (const [i, [x, y]] of arch.slice(1).entries()) b.stroke(arch[i]![0], arch[i]![1], x, y, 0.05, 0.085, mint);
  for (const x of [0.55, 0.89]) b.stroke(x, 3.12, x, 3.45, 0.05, 0.085, mint);
  b.stroke(0.18, 3.36, 0.44, 3.36, 0.06, 0.085, mint);
  b.stroke(0.34, 3.5, 0.47, 3.35, 0.06, 0.086, mint);
  b.stroke(0.34, 3.22, 0.47, 3.37, 0.06, 0.086, mint);
}

/** Emergency telephone and extinguisher in an orange cabinet, on a wall facing +X. */
function sosPoint(b: Builder): void {
  const orange = paint(METAL, 0.42, 0.13, 0.015);
  const amber = light(1, 0.5, 0.12, 4);
  b.box(0, 0.12, -0.75, 0.3, 2.2, 0.75, orange, 'XYzZ');
  b.border('X', 0.312, [-0.68, 0.3, 0.68, 2.1], [-0.6, 0.38, 0.6, 2.02], PALE);
  b.box(0.3, 0.45, 0.12, 0.33, 1.95, 0.55, BLACK, 'XYyzZ');
  b.tube([0.36, 0.5, -0.3], [0.36, 1.15, -0.3], 0.09, 0.09, 8, paint(METAL, 0.4, 0.02, 0.015), 'b');
  b.box(0.1, 2.5, -0.06, 0.72, 3.1, 0.06, amber, 'XYyzZ');
  b.border('Z', 0.07, [0.1, 2.5, 0.72, 3.1], [0.15, 2.55, 0.67, 3.05], BLACK);
}

function jetFan(b: Builder): void {
  for (const x of [-0.55, 0.55]) {
    b.tube([x, 6.15, 1.5], [x, 6.15, -1.5], 0.36, 0.36, 12, STEEL);
    b.disc([x, 6.15, 1.42], [0, 0, 1], 0.35, 12, BLACK);
    b.ring([x, 6.15, 1.5], [0, 0, 1], 0.3, 0.42, 0.03, 12, IRON);
    b.box(x - 0.05, 6.45, -0.8, x + 0.05, 6.75, 0.8, IRON, 'xXzZ');
  }
}

/** Edge of the elevated road. The outer face hangs below the deck. */
function parapet(b: Builder): void {
  const half = MODULE / 2;
  b.taper(0, [-0.24, -half, 0.24, half], 0.8, [-0.12, -half, 0.24, half], CONCRETE, 'xXY');
  b.box(0.24, -1.8, -half, 1, 0.02, half, CONCRETE, 'XYy');
  b.bar([0.05, 1.18, -half], [0.05, 1.18, half], 0.09, 0.11, STEEL);
  b.box(0.01, 0.8, -0.05, 0.09, 1.18, 0.05, STEEL, 'xXzZ');
  b.box(-0.21, 0.5, -0.08, -0.13, 0.62, 0.08, light(...PEARL, 3), 'xYyzZ');
}

function noiseWall(b: Builder): void {
  const half = MODULE / 2;
  const panel = paint(LAYER_OF.corrugated, 0.1, 0.12, 0.12);
  b.box(0, 0.9, -half, 0.08, 2.9, half, panel, 'xXY');
  b.sheet([[-0.75, 4.1, half], [-0.75, 4.1, -half], [0, 2.9, -half], [0, 2.9, half]], GLASS);
  b.box(-0.1, 0, -half, 0.12, 2.95, -half + 0.18, STEEL, 'xXzZ');
  b.bar([0, 2.9, -half + 0.09], [-0.78, 4.14, -half + 0.09], 0.14, 0.12, STEEL);
  b.bar([-0.76, 4.12, -half], [-0.76, 4.12, half], 0.06, 0.06, STEEL);
}

/** Two storeys of scaffolding against a wall, 4 m wide. */
function scaffold(b: Builder): void {
  const half = MODULE / 2;
  for (const z of [-half + 0.05, half - 0.05]) {
    for (const x of [0.25, 1.35]) b.tube([x, 0, z], [x, 4.1, z], 0.028, 0.028, 4, STEEL);
  }
  for (const y of [2, 4]) {
    b.box(0.2, y - 0.05, -half, 1.4, y, half, paint(LAYER_OF.paintedMetal, 0.2, 0.15, 0.09), 'yYX');
    b.bar([1.35, y + 0.95 - (y > 3 ? 0.9 : 0), -half], [1.35, y + 0.95 - (y > 3 ? 0.9 : 0), half], 0.045, 0.045, STEEL);
  }
  b.bar([1.37, 0.1, -half], [1.37, 2, half], 0.04, 0.04, STEEL);
  b.bar([1.37, 4, -half], [1.37, 2, half], 0.04, 0.04, STEEL);
}

function fence(b: Builder): void {
  const half = MODULE / 2;
  b.box(-0.04, 0, -half - 0.04, 0.04, 2.5, -half + 0.04, STEEL, 'xXYzZ');
  for (const y of [0.15, 1.2, 2.3]) b.bar([0, y, -half], [0, y, half], 0.035, 0.035, STEEL);
  // Braces and razor wire instead of pickets: a close row of bars seems to run backwards at speed.
  b.bar([0, 0.15, -half], [0, 2.3, 0], 0.03, 0.03, IRON);
  b.bar([0, 2.3, 0], [0, 0.15, half], 0.03, 0.03, IRON);
  b.sheet([[0.01, 0.15, half], [0.01, 0.15, -half], [0.01, 0.95, -half], [0.01, 0.95, half]], paint(LAYER_OF.corrugated, 0.12, 0.125, 0.12));
  b.bar([-0.1, 2.62, -half], [-0.1, 2.62, half], 0.12, 0.12, STEEL);
}

function container(b: Builder): void {
  const body = paint(LAYER_OF.corrugated, 0.5, 0.5, 0.5);
  b.box(-1.22, 0.1, -3.03, 1.22, 2.58, 3.03, body, 'xXYzZ');
  for (const x of [-1.22, 1.22]) for (const z of [-3.03, 3.03]) b.box(x - 0.06, 0, z - 0.06, x + 0.06, 2.62, z + 0.06, IRON, 'xXYzZ');
  for (const x of [-0.7, -0.25, 0.25, 0.7]) b.box(x - 0.03, 0.2, 3.03, x + 0.03, 2.5, 3.09, STEEL, 'xXZ');
}

/** A closed conveyor that climbs across the street from one works to another. */
function conveyor(b: Builder): void {
  const skin = paint(LAYER_OF.corrugated, 0.17, 0.18, 0.17);
  const [w, low, rise, h] = [13, 7.6, 3.4, 2.3];
  const bays = 10;
  for (let i = 0; i < bays; i++) {
    const [x0, x1] = [lerp(-w, w, i / bays), lerp(-w, w, (i + 1) / bays)];
    const [y0, y1] = [low + (rise * i) / bays, low + (rise * (i + 1)) / bays];
    b.face([[x0, y0, 0.9], [x1, y1, 0.9], [x1, y1 + h, 0.9], [x0, y0 + h, 0.9]], skin);
    b.face([[x1, y1, -0.9], [x0, y0, -0.9], [x0, y0 + h, -0.9], [x1, y1 + h, -0.9]], skin);
    b.face([[x0, y0, -0.9], [x1, y1, -0.9], [x1, y1, 0.9], [x0, y0, 0.9]], IRON);
    b.face([[x0, y0 + h, 0.9], [x1, y1 + h, 0.9], [x1, y1 + h, -0.9], [x0, y0 + h, -0.9]], RUST);
    b.box(x0 - 0.06, y0 - 0.1, 0.9, x0 + 0.06, y0 + h, 0.98, STEEL, 'xXZ');
    // Every third window is lit.
    const m = (x0 + x1) / 2;
    const y = (y0 + y1) / 2 + 1.15;
    b.box(m - 0.5, y, 0.9, m + 0.5, y + 0.55, 0.93, i % 3 === 1 ? light(1, 0.68, 0.34, 2) : GLASS, 'Z');
  }
  for (const s of [-1, 1]) for (const z of [-0.8, 0.8]) b.bar([s * 9.4, 0.15, z * 1.6], [s * 9.4, low + (rise * (s * 9.4 + w)) / (2 * w), z], 0.22, 0.22, IRON);
}

/** 8 m of pipes on a steel frame, along the road. */
function pipeRack(b: Builder): void {
  const lagged = paint(LAYER_OF.plaster, 0.3, 0.3, 0.27);
  for (const z of [-3.9, 0]) {
    for (const x of [-1.3, 1.3]) b.box(x - 0.1, 0, z - 0.1, x + 0.1, 6.2, z + 0.1, IRON, 'xXYzZ');
    for (const y of [3, 4.6, 6]) b.bar([-1.4, y, z], [1.4, y, z], 0.14, 0.18, IRON);
  }
  for (const [x, y, r, m] of [[-0.9, 3.4, 0.3, RUST], [-0.1, 3.3, 0.2, STEEL], [0.8, 3.4, 0.32, lagged], [-0.7, 5, 0.32, lagged], [0.3, 4.9, 0.22, RUST], [1, 4.85, 0.16, STEEL], [-0.8, 6.3, 0.2, STEEL], [0.4, 6.4, 0.3, RUST]] as const) {
    b.tube([x, y, -4], [x, y, 4], r, r, 8, m);
  }
  b.box(-1.5, 5.5, -0.15, -1.4, 5.75, 0.15, light(1, 0.7, 0.4, 4), 'xyYzZ');
}

/** Gatekeeper's hut with a lit window towards the road and a barrier along it. */
function gatehouse(b: Builder): void {
  const white = paint(METAL, 0.42, 0.42, 0.4);
  const red = paint(METAL, 0.34, 0.05, 0.03);
  b.box(-1.1, 0, -1.3, 1.1, 2.7, 1.3, PANELS, 'xXzZ');
  b.box(-1.35, 2.7, -1.55, 1.35, 2.9, 1.55, IRON);
  b.box(-1.13, 1.05, -1, -1.1, 2.2, 1, light(1, 0.78, 0.48, 2.2), 'xyYzZ');
  b.box(-0.7, 1.05, 1.3, 0.7, 2.2, 1.33, light(1, 0.78, 0.48, 2.2), 'xXyYZ');
  b.box(-1.55, 0, 1.75, -1.25, 1.1, 2.05, BLACK, 'xXYzZ');
  for (let i = 0; i < 6; i++) b.box(-1.44, 0.92, 2.05 + i * 0.8, -1.36, 1.04, 2.85 + i * 0.8, i % 2 ? white : red, 'xXyY');
}

/** Stacks of pallets and drums under a tarpaulin. */
function pallets(b: Builder): void {
  const wood = paint(LAYER_OF.paintedMetal, 0.2, 0.13, 0.07);
  const sheet = paint(LAYER_OF.plaster, 0.06, 0.12, 0.17);
  const drum = paint(METAL, 0.05, 0.14, 0.2);
  for (const [z, n] of [[-1.9, 9], [-0.6, 6]] as const) for (let i = 0; i < n; i++) b.box(-0.6, i * 0.17 + 0.02, z - 0.5, 0.6, i * 0.17 + 0.15, z + 0.5, wood, 'xXYzZ');
  b.taper(0, [-0.75, 0.15, 0.75, 1.55], 1.7, [-0.5, 0.35, 0.5, 1.4], sheet, 'xXzZY');
  for (const [x, z] of [[-0.35, 1.95], [0.35, 1.95], [0, 2.55]] as const) b.tube([x, 0, z], [x, 0.9, z], 0.3, 0.3, 8, drum, 'b');
}

function silo(b: Builder): void {
  const steel = paint(LAYER_OF.corrugated, 0.22, 0.23, 0.23);
  b.tube([0, 2.4, 0], [0, 15, 0], 2.6, 2.6, 16, steel);
  b.tube([0, 15, 0], [0, 16.4, 0], 2.7, 0.4, 16, STEEL, 'b');
  b.tube([0, 0.9, 0], [0, 2.4, 0], 0.6, 2.6, 16, STEEL);
  for (const [x, z] of [[-1.9, -1.9], [1.9, -1.9], [-1.9, 1.9], [1.9, 1.9]]) b.box(x - 0.14, 0, z - 0.14, x + 0.14, 3.6, z + 0.14, IRON, 'xXzZ');
  for (const x of [-0.25, 0.25]) b.bar([x, 0, 2.72], [x, 16, 2.72], 0.05, 0.05, IRON);
  for (let y = 1; y < 16; y += 1) b.bar([-0.25, y, 2.72], [0.25, y, 2.72], 0.04, 0.04, IRON);
  b.box(-0.1, 16.4, -0.1, 0.1, 16.7, 0.1, light(1, 0.08, 0.04, 4));
}

function tank(b: Builder): void {
  const shell = paint(LAYER_OF.paintedMetal, 0.24, 0.24, 0.22);
  b.tube([0, 0, 0], [0, 7.5, 0], 5, 5, 24, shell);
  b.tube([0, 7.5, 0], [0, 8.4, 0], 5, 0.6, 24, STEEL, 'b');
  for (const y of [2.5, 5, 7.4]) b.tube([0, y, 0], [0, y + 0.14, 0], 5.06, 5.06, 24, IRON);
  b.bar([-5.1, 0.1, 0.5], [-3.2, 7.9, 4], 0.5, 0.08, IRON);
}

function chimney(b: Builder): void {
  const brick = paint(LAYER_OF.brick, 0.16, 0.1, 0.08);
  b.tube([0, 0, 0], [0, 36, 0], 2, 1.25, 14, brick);
  for (const y of [34.6, 27]) b.tube([0, y, 0], [0, y + 0.6, 0], 1.6, 1.6, 14, CONCRETE, 'ab');
  const red = light(1, 0.07, 0.03, 5);
  for (const y of [35.4, 27.8]) for (const [x, z] of [[1.62, 0], [-1.62, 0], [0, 1.62], [0, -1.62]]) b.box(x - 0.12, y, z - 0.12, x + 0.12, y + 0.3, z + 0.12, red);
}

/** Tower crane with a 34 m jib along +X. */
function crane(b: Builder): void {
  const yellow = paint(METAL, 0.32, 0.19, 0.03);
  const h = 46;
  for (const [x, z] of [[-0.8, -0.8], [0.8, -0.8], [0.8, 0.8], [-0.8, 0.8]]) b.bar([x, 0.1, z], [x, h, z], 0.14, 0.14, yellow);
  for (let i = 0; i < 14; i++) {
    const [y0, y1] = [0.1 + (i * h) / 14, ((i + 1) * h) / 14];
    const s = i % 2 ? 1 : -1;
    for (const f of [-0.8, 0.8]) {
      b.bar([-0.8 * s, y0, f], [0.8 * s, y1, f], 0.07, 0.07, yellow);
      b.bar([f, y0, 0.8 * s], [f, y1, -0.8 * s], 0.07, 0.07, yellow);
    }
  }
  b.box(-1.3, h, -1.2, 1.3, h + 2.2, 1.2, IRON);
  for (const z of [-0.6, 0.6]) b.bar([-11, h + 2.4, z], [34, h + 2.4, z], 0.14, 0.14, yellow);
  b.bar([-11, h + 3.8, 0], [34, h + 3.6, 0], 0.14, 0.14, yellow);
  for (let i = 0; i < 18; i++) {
    const x = -11 + i * 2.5;
    b.bar([x, h + 2.4, i % 2 ? 0.6 : -0.6], [x + 1.25, h + 3.7, 0], 0.06, 0.06, yellow);
    b.bar([x + 1.25, h + 3.7, 0], [x + 2.5, h + 2.4, i % 2 ? -0.6 : 0.6], 0.06, 0.06, yellow);
  }
  b.bar([0, h + 8, 0], [24, h + 3.7, 0], 0.05, 0.05, IRON);
  b.bar([0, h + 8, 0], [-10, h + 3.8, 0], 0.05, 0.05, IRON);
  b.bar([0, h + 2.2, 0], [0, h + 8, 0], 0.4, 0.4, yellow);
  b.box(-11, h + 0.6, -0.9, -8, h + 2.4, 0.9, CONCRETE);
  const red = light(1, 0.07, 0.03, 5);
  for (const [x, y] of [[0, h + 8], [33.8, h + 3.8], [17, h + 3.8]]) b.box(x - 0.18, y, -0.18, x + 0.18, y + 0.4, 0.18, red);
}

/** Kerb to drive over, 4 m along z, rising away from the road. The road is towards -X. */
function rumble(b: Builder): void {
  const red = paint(LAYER_OF.concrete, 0.36, 0.035, 0.02);
  const white = paint(LAYER_OF.concrete, 0.42, 0.42, 0.4);
  const [w, rise] = [0.95, 0.07];
  const teeth = 8;
  for (let i = 0; i < teeth; i++) {
    const m = i < teeth / 2 ? red : white;
    const z0 = MODULE / 2 - (i * MODULE) / teeth;
    const z1 = z0 - MODULE / teeth;
    // Each tooth faces the oncoming wheels with its gentle side.
    b.face([[-w / 2, 0.006, z0], [w / 2, rise * 0.5, z0], [w / 2, rise, z1], [-w / 2, 0.012, z1]], m);
    b.face([[-w / 2, 0.012, z1], [w / 2, rise, z1], [w / 2, rise * 0.5, z1], [-w / 2, 0.006, z1]], m);
  }
}

/** Three tyres high and 4 m long, with a painted belt towards the road. */
function tyreWall(b: Builder): void {
  const rubber = paint(METAL, 0.022, 0.022, 0.023);
  const stacks = 6;
  for (let i = 0; i < stacks; i++) {
    const z = -MODULE / 2 + (i + 0.5) * (MODULE / stacks);
    for (let k = 0; k < 3; k++) {
      b.tube([0, k * 0.27, z], [0, k * 0.27 + 0.13, z], 0.29, 0.335, 8, rubber);
      b.tube([0, k * 0.27 + 0.13, z], [0, k * 0.27 + 0.265, z], 0.335, 0.29, 8, rubber, k === 2 ? 'b' : '');
    }
  }
  const red = paint(METAL, 0.36, 0.035, 0.02);
  const white = paint(METAL, 0.42, 0.42, 0.4);
  for (const [z, m] of [[-MODULE / 2, red], [0, white]] as const) b.box(-0.37, 0.12, z, -0.34, 0.66, z + MODULE / 2, m, 'xY');
}

/** Fence that leans over the road at the top, 4 m long. */
function catchFence(b: Builder): void {
  const half = MODULE / 2;
  b.bar([0, 0, -half], [0, 3, -half], 0.09, 0.09, STEEL);
  b.bar([0, 3, -half], [-0.7, 3.8, -half], 0.08, 0.08, STEEL);
  for (let i = 0; i < 6; i++) b.bar([0, 0.9 + i * 0.42, -half], [0, 0.9 + i * 0.42, half], 0.014, 0.014, STEEL);
  for (const [x, y] of [[-0.25, 3.28], [-0.5, 3.57], [-0.7, 3.8]] as const) b.bar([x, y, -half], [x, y, half], 0.014, 0.014, STEEL);
}

/** Lit arrow board, 2.4 m wide, facing +Z. */
function chevron(b: Builder, right: boolean): void {
  const yellow = light(1, 0.62, 0.08, 1.7);
  const s = right ? 1 : -1;
  b.box(-1.25, 0.55, -0.06, 1.25, 1.75, 0, BLACK);
  for (const x of [-0.95, 0.95]) b.box(x - 0.04, 0, -0.05, x + 0.04, 0.55, 0, STEEL, 'xXzZ');
  for (const c of [-0.72, 0.06, 0.84]) {
    const at = (x: number, y: number): Vec => [s * (c + x), y, 0.012];
    for (const half of [[at(-0.36, 0.63), at(-0.02, 0.63), at(0.3, 1.15), at(-0.04, 1.15)], [at(-0.04, 1.15), at(0.3, 1.15), at(-0.02, 1.67), at(-0.36, 1.67)]]) {
      b.face(right ? half : half.reverse(), yellow);
    }
  }
}

/** Countdown board before a corner: three, two, then one slanted bar. Faces +Z. */
function brakeBoard(b: Builder, bars: number): void {
  b.box(-0.5, 0.9, -0.04, 0.5, 2.3, 0, light(1, 0.95, 0.86, 0.75), 'xXyYZ');
  b.box(-0.5, 0.9, -0.05, 0.5, 2.3, -0.04, IRON, 'z');
  for (const x of [-0.35, 0.35]) b.box(x - 0.03, 0, -0.05, x + 0.03, 0.9, 0, STEEL, 'xXzZ');
  const red = light(1, 0.06, 0.03, 0.9);
  for (let i = 0; i < bars; i++) {
    const y = 1.6 + (i - (bars - 1) / 2) * 0.4;
    b.face([[-0.42, y - 0.24, 0.01], [0.42, y + 0.06, 0.01], [0.42, y + 0.24, 0.01], [-0.42, y - 0.06, 0.01]], red);
  }
}

/** Gantry over the start line with a chequered beam and a row of lamps, facing +Z. */
function startGantry(b: Builder): void {
  const [low, high, reach] = [6.1, 7.7, 7.4];
  const white = light(1, 0.96, 0.88, 1.1);
  for (const s of [-1, 1]) {
    b.box(s * reach - 0.3, 0.15, -0.3, s * reach + 0.3, high + 0.2, 0.3, IRON, 'xXYzZ');
    b.box(s * reach - 0.45, 0.15, -0.45, s * reach + 0.45, 0.9, 0.45, CONCRETE, 'xXYzZ');
  }
  b.box(-reach, low, -0.45, reach, high, 0.45, BLACK);
  const [columns, rows] = [28, 3];
  const size = (2 * reach - 0.8) / columns;
  for (let i = 0; i < columns; i++) {
    for (let j = 0; j < rows; j++) {
      if ((i + j) % 2) continue;
      const x = -reach + 0.4 + i * size;
      const y = high - 0.06 - (j + 1) * (size * 0.8);
      b.panel('Z', 0.46, x, y, x + size, y + size * 0.8, white);
    }
  }
  for (let i = 0; i < 5; i++) {
    const x = (i - 2) * 1.1;
    b.box(x - 0.4, low - 0.02, 0.45, x + 0.4, low + 0.32, 0.6, BLACK);
    b.disc([x, low + 0.15, 0.615], [0, 0, 1], 0.12, 10, light(0.2, 1, 0.45, 5));
  }
  b.box(-reach, low - 0.05, -0.1, reach, low - 0.01, 0.1, light(...PEARL, 5), 'yzZ');
}

/** Chequered line across the road, painted on. */
function startLine(b: Builder): void {
  const white = paint(LAYER_OF.concrete, 0.36, 0.36, 0.34);
  const black = paint(LAYER_OF.concrete, 0.012, 0.012, 0.012);
  const size = 0.5;
  for (let i = 0; i < 24; i++) {
    for (let j = 0; j < 2; j++) b.box(-6 + i * size, 0.012, (j - 1) * size, -6 + (i + 1) * size, 0.012, j * size, (i + j) % 2 ? white : black, 'Y');
  }
}

/** Painted bracket of one place on the grid; the car stands behind its bar (+Z). */
function gridBox(b: Builder): void {
  const white = paint(LAYER_OF.concrete, 0.34, 0.34, 0.32);
  b.box(-1.2, 0.012, -0.08, 1.2, 0.012, 0.08, white, 'Y');
  for (const x of [-1.2, 1.08]) b.box(x, 0.012, 0.08, x + 0.12, 0.012, 1.3, white, 'Y');
}

function slicedBox(b: Builder): void {
  for (let i = 0; i < SLICES; i++) {
    const ends = i === 0 ? 'z' : i === SLICES - 1 ? 'Z' : '';
    b.box(-0.5, -0.5, i / SLICES - 0.5, 0.5, 0.5, (i + 1) / SLICES - 0.5, paint(LAYER_OF.concrete, 1, 1, 1), `xXyY${ends}`);
  }
}

/** 8 m of stand: six steps, a roof and a strip of light. Front edge at x = 0, the road towards -X. */
export const STAND = { length: 8, rows: 6, depth: 0.85, rise: 0.42, base: 1.1 } as const;
function grandstand(b: Builder): void {
  const { length, rows, depth, rise, base } = STAND;
  const half = length / 2;
  const seat = paint(METAL, 0.07, 0.11, 0.16);
  b.box(0, 0, -half, 0.1, base + 0.9, half, PANELS, 'xXY');
  for (let i = 0; i < rows; i++) {
    const [x, y] = [0.1 + i * depth, base + i * rise];
    b.box(x, y - rise, -half, x + depth, y, half, CONCRETE, 'xY');
    b.box(x + 0.45, y, -half + 0.3, x + 0.85, y + 0.42, half - 0.3, seat, 'xYzZ');
  }
  const back = 0.1 + rows * depth;
  const top = base + rows * rise + 3.2;
  b.box(back, 0, -half, back + 0.2, top, half, PANELS, 'xXzZ');
  b.face([[-0.6, top + 0.5, half], [-0.6, top + 0.5, -half], [back + 0.2, top, -half], [back + 0.2, top, half]].reverse() as unknown as Vec[], IRON);
  b.face([[-0.6, top + 0.52, half], [-0.6, top + 0.52, -half], [back + 0.2, top + 0.02, -half], [back + 0.2, top + 0.02, half]] as unknown as Vec[], IRON);
  b.bar([back, top - 1.6, -half + 0.2], [0.2, top + 0.4, -half + 0.2], 0.1, 0.14, STEEL);
  b.box(-0.5, top + 0.36, -half + 0.4, -0.35, top + 0.46, half - 0.4, light(...PEARL, 5), 'xXyzZ');
}

/** People in the seats of one stand, simple enough for hundreds: a coat, a head and sometimes a raised arm. */
function crowd(b: Builder): void {
  let state = 77;
  const random = (): number => (state = (state * 16807) % 2147483647) / 2147483647;
  const coats = [[0.03, 0.035, 0.045], [0.1, 0.09, 0.075], [0.22, 0.035, 0.025], [0.04, 0.07, 0.12], [0.3, 0.2, 0.03], [0.16, 0.16, 0.15], [0.03, 0.09, 0.1]] as const;
  const { length, rows, depth, rise, base } = STAND;
  for (let row = 0; row < rows; row++) {
    for (let i = 0; i < 12; i++) {
      const [present, sway, stands, dye] = [random(), random(), random(), random()];
      if (present > 0.78) continue;
      const z = -length / 2 + 0.55 + i * 0.63 + (sway - 0.5) * 0.12;
      const x = 0.1 + row * depth + (stands < 0.3 ? 0.3 : 0.55);
      const y = base + row * rise + (stands < 0.3 ? 0.75 : 0.42);
      const c = coats[Math.floor(dye * coats.length)]!;
      const coat = paint(METAL, c[0], c[1], c[2]);
      b.taper(y, [x - 0.13, z - 0.21, x + 0.12, z + 0.21], y + 0.58, [x - 0.1, z - 0.19, x + 0.09, z + 0.19], coat, 'xzZY');
      b.box(x - 0.09, y + 0.62, z - 0.075, x + 0.08, y + 0.84, z + 0.075, paint(METAL, 0.24, 0.16, 0.11), 'xzZY');
      if (sway > 0.8) b.bar([x - 0.05, y + 0.5, z + 0.2], [x - 0.12, y + 1.05, z + 0.26], 0.07, 0.07, coat);
    }
  }
}

/** Builds every part once; share the geometries between all instances. Axes and origins are per part. */
/** `fine` is false on low quality, where the largest parts get fewer sides. */
export function createKit(fine = true): Kit {
  const make = (draw: (b: Builder) => void): BufferGeometry => {
    const builder = new Builder();
    draw(builder);
    return builder.build();
  };
  return {
    box: make((b) => b.box(-0.5, -0.5, -0.5, 0.5, 0.5, 0.5, paint(LAYER_OF.concrete, 1, 1, 1))),
    // The same box in as many slices as a facade has, so that ledges stay on the wall in a bend.
    strip: make(slicedBox),
    // The same again for canopies, walls and roofs, which are big enough to cast a shadow.
    beam: make(slicedBox),
    // A lit tube that bends with the wall it hangs on.
    lightStrip: make((b) => {
      for (let i = 0; i < SLICES; i++) b.box(-0.5, -0.5, i / SLICES - 0.5, 0.5, 0.5, (i + 1) / SLICES - 0.5, light(1, 1, 1, 3), 'xXy');
    }),
    pipe: make((b) => b.tube([0, 0, 0], [0, 1, 0], 0.5, 0.5, 8, paint(LAYER_OF.rust, 1, 1, 1))),
    pipeBracket: make(pipeBracket),
    acUnit: make(acUnit),
    balcony: make(balcony),
    fireEscape: make(fireEscape),
    louvre: make(louvre),
    duct: make(duct),
    awning: make(awning),
    waterTank: make(waterTank),
    roofUnit: make(roofUnit),
    antenna: make(antenna),
    roofHut: make(roofHut),
    lamp: make(lamp),
    bollard: make(bollard),
    gantry: make((b) => gantry(b)),
    signGantry: make((b) => gantry(b, false)),
    footbridge: make(footbridge),
    cables: make(cables),
    bin: make(bin),
    cabinet: make(cabinet),
    standpipe: make(standpipe),
    newsbox: make(newsbox),
    dumpster: make(dumpster),
    barrier: make(barrier),
    adPanel: make(adPanel),
    shelter: make(shelter),
    kiosk: make(kiosk),
    treePlanter: make(treePlanter),
    guardRail: make(guardRail),
    jersey: make(jersey),
    hoarding: make(hoarding),
    cone: make(cone),
    pipeBridge: make(pipeBridge),
    lightString: make(lightString),
    tunnelSection: make(tunnelSection),
    tunnelPortal: make(tunnelPortal),
    laneSignal: make(laneSignal),
    orrery: orreryGeometry(fine),
    exitDoor: make(exitDoor),
    conveyor: make(conveyor),
    pipeRack: make(pipeRack),
    gatehouse: make(gatehouse),
    pallets: make(pallets),
    sosPoint: make(sosPoint),
    jetFan: make(jetFan),
    parapet: make(parapet),
    noiseWall: make(noiseWall),
    scaffold: make(scaffold),
    fence: make(fence),
    container: make(container),
    silo: make(silo),
    tank: make(tank),
    chimney: make(chimney),
    crane: make(crane),
    rumble: make(rumble),
    tyreWall: make(tyreWall),
    catchFence: make(catchFence),
    chevronL: make((b) => chevron(b, false)),
    chevronR: make((b) => chevron(b, true)),
    brake1: make((b) => brakeBoard(b, 1)),
    brake2: make((b) => brakeBoard(b, 2)),
    brake3: make((b) => brakeBoard(b, 3)),
    startGantry: make(startGantry),
    startLine: make(startLine),
    gridBox: make(gridBox),
    grandstand: make(grandstand),
    crowd: make(crowd),
  };
}

/**
 * The same part without its thin bars and small pieces, for the reflections, where they are smaller than a pixel or
 * blurred away. What gives light stays whole. Null where little would go, or so much of the surface that the shape
 * would suffer, as with a cone made of nothing but small faces. What instances bring is shared with the part.
 */
export function thinnedPart(geometry: BufferGeometry, smallest = 0.015): BufferGeometry | null {
  const position = geometry.getAttribute('position');
  const glow = geometry.getAttribute('kit');
  if (geometry.index || !glow) return null;
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
  const kept: number[] = [];
  let surface = 0;
  let left = 0;
  for (let i = 0; i < position.count; i += 3) {
    a.fromBufferAttribute(position, i);
    b.fromBufferAttribute(position, i + 1).sub(a);
    c.fromBufferAttribute(position, i + 2).sub(a);
    const area = b.cross(c).length() / 2;
    surface += area;
    if (glow.getY(i) === 0 && area < smallest) continue;
    left += area;
    kept.push(i, i + 1, i + 2);
  }
  if (kept.length > position.count * 0.8 || left < surface * 0.75) return null;
  const thinned = new BufferGeometry();
  for (const [name, attribute] of Object.entries(geometry.attributes)) {
    if (!(attribute instanceof BufferAttribute)) {
      thinned.setAttribute(name, attribute);
      continue;
    }
    const size = attribute.itemSize;
    const values = new Float32Array(kept.length * size);
    kept.forEach((from, to) => values.set(attribute.array.subarray(from * size, (from + 1) * size), to * size));
    thinned.setAttribute(name, new BufferAttribute(values, size));
  }
  thinned.computeBoundingSphere();
  return thinned;
}

export function kitTriangles(geometry: BufferGeometry): number {
  return (geometry.index ?? geometry.getAttribute('position')).count / 3;
}
