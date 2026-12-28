import {
  BoxGeometry, BufferAttribute, BufferGeometry, CatmullRomCurve3, CylinderGeometry, ExtrudeGeometry, InterleavedBuffer, InterleavedBufferAttribute, LatheGeometry, Shape,
  SphereGeometry, TubeGeometry, Vector2, Vector3, type TypedArray,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeVertices, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Vec3 } from '../core/types';

/*
 * What a vehicle carries on top of a shared body: a roof sign, a cone, a crane. The parts are built here in code, in
 * metres and in the space of that body, and appended to its geometry at load time with the same vertex attributes.
 * Each vertex is tagged with the style that shows it, and the vertex shader folds away all others. So a type with parts
 * of its own draws with the fleets of its body and adds no draw call.
 */

/** Which vehicle of a body an instance is. 0 is the body as it is. */
export const STYLE = { plain: 0, taxi: 1, icecream: 2, towtruck: 3, rust: 4, parcel: 5, tuner: 6, canoe: 7, mattress: 8, camper: 9, freight: 10, boxed: 11, advert: 12 } as const;
export type Style = (typeof STYLE)[keyof typeof STYLE];
/** sRGB colours that the vehicle shader tells surfaces apart by: of tools/blender/traffic/kit.py, and `ticking` of a part here. */
export const SURFACE_COLORS = { decal: 0xb9bdb8, ink: 0x14181c, panel: 0x9a9c98, ticking: 0xd6cfba } as const;
/** Tags are kept in _extra as -tag / TAGS; number plates use its positive half. */
export const TAGS = 32;
/** Where the tow truck's light bar stands on the pickup; the shader throws its light from there. */
export const BEACON: Vec3 = [0.3, 1.93, 0.36];

/**
 * Where the point `dx` metres to the right of and `forward` metres ahead of a vehicle at offset `x` lies in road
 * coordinates, in a bend of `curvature`. `turn` is how much the road has turned there, + to the right. The road shader
 * bends each instance about its own origin, so a second instance that hangs on a first one has to be placed by this.
 */
export function inBend(x: number, dx: number, forward: number, curvature: number, out: { x: number; s: number; turn: number }): typeof out {
  if (Math.abs(curvature) < 1e-5) {
    out.x = x + dx;
    out.s = forward;
    out.turn = 0;
    return out;
  }
  const radius = 1 / curvature;
  const side = Math.sign(radius);
  const across = radius - x - dx;
  out.turn = Math.atan2(side * forward, side * across);
  out.s = out.turn * radius;
  out.x = radius - side * Math.hypot(across, forward);
  return out;
}

/** sRGB colour, share of paint, roughness, metalness, kind as in trafficMaterial.ts. */
type Surface = readonly [color: number, paint: number, rough: number, metal: number, kind: number];
const surface = (color: number, rough: number, metal = 0, kind = 0, paint = 0): Surface => [color, paint, rough, metal, kind];
const M = {
  paint: surface(0xffffff, 0.3, 0, 0, 1),
  white: surface(0xd8dad6, 0.32),
  black: surface(0x111214, 0.6),
  gloss: surface(0x0a0b0d, 0.18),
  metal: surface(0x55585c, 0.4, 0.9),
  chrome: surface(0xa8adb2, 0.18, 1),
  warn: surface(0xd99a12, 0.45),
  /** Lit from inside: LIT in the shader. */
  sign: surface(0xf4e6bc, 0.35, 0, 9),
  hatch: surface(0xc9a870, 0.6, 0, 9),
  waffle: surface(0xc58a46, 0.7),
  waffleDark: surface(0x8f5a24, 0.7),
  strawberry: surface(0xe0607e, 0.42),
  vanilla: surface(0xf0dfae, 0.45),
  cherry: surface(0xa80f1a, 0.15),
  pink: surface(0xd8748c, 0.35),
  cream: surface(0xece3c6, 0.35),
  /** A window: GLASS in the shader, which mirrors the street. */
  glass: surface(0x0a0c0e, 0.05, 0, 7),
  /** Tail and brake lamps: TAIL in the shader. */
  lamp: surface(0xff2a12, 0.3, 0, 1),
  wood: surface(0x7a4a22, 0.55),
  hull: surface(0xb02a16, 0.24),
  inside: surface(0x241a12, 0.7),
  blade: surface(0xc9a15a, 0.45),
  strap: surface(0x17181a, 0.75),
  buckle: surface(0xb07c12, 0.35, 0.6),
  ticking: surface(SURFACE_COLORS.ticking, 0.85),
  solar: surface(0x0c1430, 0.2, 0.4),
  tube: surface(0xe8ecf0, 0.2, 0, 9),
  /** The two halves of a light bar; SIREN_RED and SIREN_BLUE in the shader, amber on a tow truck. */
  beaconLeft: surface(0xb06008, 0.15, 0, 3),
  beaconRight: surface(0xb06008, 0.15, 0, 12),
} as const;

export interface Part {
  readonly geometry: BufferGeometry;
  readonly surface: Surface;
  readonly style: Style;
}

interface Placed {
  readonly at?: Vec3;
  /** Turns about x, then z, then y, before it is moved to `at`. */
  readonly turn?: Vec3;
}

/** Collects the parts of one style at one level of detail: 0 near, 1 middle, 2 far. */
class Kit {
  readonly parts: Part[] = [];
  constructor(readonly level: number, private readonly style: Style) {}

  add(geometry: BufferGeometry, surf: Surface, { at = [0, 0, 0], turn = [0, 0, 0] }: Placed = {}): void {
    geometry.rotateX(turn[0]).rotateZ(turn[2]).rotateY(turn[1]).translate(...at);
    this.parts.push({ geometry, surface: surf, style: this.style });
  }

  /** A box with rounded edges up close; a plain one further away, where an edge is finer than a pixel. */
  box(size: Vec3, at: Vec3, surf: Surface, round = 0.012, turn?: Vec3): void {
    const radius = Math.min(round, 0.45 * Math.min(...size));
    let geometry: BufferGeometry = new BoxGeometry(...size);
    // Too small an edge to see is not worth a hundred triangles.
    if (this.level === 0 && radius > 0.01) {
      geometry = new RoundedBoxGeometry(...size, radius > 0.025 ? 2 : 1, radius);
      geometry.deleteAttribute('uv');
      geometry = mergeVertices(geometry);
    }
    this.add(geometry, surf, { at, turn });
  }

  /** `profile` is [radius, height] from the bottom up, turned about the vertical. */
  lathe(profile: readonly (readonly [number, number])[], at: Vec3, surf: Surface, segments = 24, turn?: Vec3): void {
    const count = Math.max(6, segments >> (2 * this.level));
    this.add(new LatheGeometry(profile.map(([r, y]) => new Vector2(r, y)), count), surf, { at, turn });
  }

  ball(radius: number, at: Vec3, surf: Surface, stretch = 1): void {
    const around = Math.max(6, Math.round([18, 10, 7][this.level]! * (radius < 0.12 ? 0.5 : 1)));
    this.add(new SphereGeometry(radius, around, Math.ceil(around * 0.65)).scale(1, stretch, 1), surf, { at });
  }

  tube(path: readonly Vec3[], radius: number, surf: Surface, sides = 8): void {
    const curve = new CatmullRomCurve3(path.map((p) => new Vector3(...p)), false, 'catmullrom', 0.05);
    const steps = path.length > 2 ? (path.length - 1) * (this.level === 0 ? 3 : 2) : 1;
    this.add(new TubeGeometry(curve, steps, radius, Math.max(3, sides >> this.level), false), surf);
  }

  /** A straight bar of round section between two points, closed at both ends. */
  rod(from: Vec3, to: Vec3, radius: number, surf: Surface, sides = 10): void {
    const way = new Vector3(...to).sub(new Vector3(...from));
    const geometry = new CylinderGeometry(radius, radius, way.length(), Math.max(4, sides >> this.level));
    geometry.rotateX(Math.PI / 2).lookAt(way);
    this.add(geometry, surf, { at: [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2, (from[2] + to[2]) / 2] });
  }

  /** A square girder between two points in the plane along the car. */
  girder(from: Vec3, to: Vec3, wide: number, deep: number, surf: Surface): void {
    const [dy, dz] = [to[1] - from[1], to[2] - from[2]];
    this.box([wide, deep, Math.hypot(dy, dz)], [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2, (from[2] + to[2]) / 2], surf, 0.02, [-Math.atan2(dy, dz), 0, 0]);
  }

  /**
   * A side view, [z, y] going round, drawn out to `width` across the car, with rounded edges up close.
   */
  extrude(profile: readonly (readonly [number, number])[], width: number, surf: Surface, round = 0.04): void {
    const bevel = this.level === 0 ? round : 0;
    let geometry: BufferGeometry = new ExtrudeGeometry(new Shape(profile.map(([z, y]) => new Vector2(z, y))), {
      depth: width - 2 * bevel,
      bevelEnabled: bevel > 0,
      bevelThickness: bevel,
      bevelSize: bevel,
      bevelOffset: -bevel,
      bevelSegments: 2,
    });
    geometry.deleteAttribute('uv');
    geometry = mergeVertices(toCreasedNormals(geometry, 0.7));
    this.add(geometry.rotateY(-Math.PI / 2).translate(width / 2 - bevel, 0, 0), surf);
  }

  /**
   * A box with round edges that `shape` may bend: it gets each vertex, measured from the middle, and writes it back.
   */
  soft(size: Vec3, at: Vec3, surf: Surface, round: number, shape: (v: Vector3) => void): void {
    const n = [12, 6, 3][this.level]!;
    const counts = [n - 2, 3, n];
    let geometry: BufferGeometry = new BoxGeometry(1, 1, 1, counts[0], counts[1], counts[2]);
    geometry.deleteAttribute('uv');
    geometry.deleteAttribute('normal');
    const position = geometry.getAttribute('position');
    const v = new Vector3();
    const core = new Vector3();
    for (let i = 0; i < position.count; i++) {
      v.fromBufferAttribute(position, i);
      for (let k = 0; k < 3; k++) {
        const [count, half] = [counts[k]!, size[k]! / 2];
        const step = Math.round((v.getComponent(k) + 0.5) * count);
        // The first and last strips are as wide as the rounding.
        const inner = count > 2 ? -half + round + ((step - 1) / (count - 2)) * 2 * (half - round) : 0;
        v.setComponent(k, step === 0 ? -half : step === count ? half : inner);
        core.setComponent(k, Math.max(round - half, Math.min(half - round, v.getComponent(k))));
      }
      v.sub(core).setLength(round).add(core);
      shape(v);
      position.setXYZ(i, v.x, v.y, v.z);
    }
    geometry = mergeVertices(geometry);
    geometry.computeVertexNormals();
    this.add(geometry, surf, { at });
  }

  /** A flat band through points across the car, at one z, `wide` along it. */
  strap(points: readonly (readonly [number, number])[], z: number, wide: number, surf: Surface): void {
    for (let i = 1; i < points.length; i++) {
      const [ax, ay] = points[i - 1]!;
      const [bx, by] = points[i]!;
      this.add(new BoxGeometry(Math.hypot(bx - ax, by - ay) + 0.012, 0.012, wide), surf, { at: [(ax + bx) / 2, (ay + by) / 2, z], turn: [0, 0, Math.atan2(by - ay, bx - ax)] });
    }
  }

  /** Block letters as bars, on a face that looks towards +z, or -z if `back` is false; `at` is the middle of the word. */
  word(text: string, at: Vec3, height: number, surf: Surface, back = true): void {
    const width = height * 0.66;
    const gap = height * 0.3;
    const stroke = height * 0.18;
    const face = back ? 1 : -1;
    let x = -(text.length * width + (text.length - 1) * gap) / 2;
    for (const letter of text) {
      for (const [x0, y0, x1, y1] of LETTERS[letter]!) {
        const [dx, dy] = [(x1 - x0) * (width - stroke), (y1 - y0) * (height - stroke)];
        const length = Math.hypot(dx, dy) + stroke;
        const middle = x + stroke / 2 + ((x0 + x1) / 2) * (width - stroke);
        const rise = stroke / 2 + ((y0 + y1) / 2) * (height - stroke) - height / 2;
        this.box([length, stroke, 0.008], [at[0] + face * middle, at[1] + rise, at[2]], surf, 0, [0, 0, face * Math.atan2(dy, dx)]);
      }
      x += width + gap;
    }
  }
}

/** Strokes from (x0, y0) to (x1, y1) in a letter's box, y up. */
const LETTERS: Readonly<Record<string, readonly (readonly [number, number, number, number])[]>> = {
  A: [[0, 0, 0.5, 1], [0.5, 1, 1, 0], [0.22, 0.34, 0.78, 0.34]],
  C: [[0, 0, 0, 1], [0, 1, 1, 1], [0, 0, 1, 0]],
  E: [[0, 0, 0, 1], [0, 1, 1, 1], [0, 0.5, 0.75, 0.5], [0, 0, 1, 0]],
  I: [[0.5, 0, 0.5, 1]],
  S: [[0, 1, 1, 1], [0, 0.5, 0, 1], [0, 0.5, 1, 0.5], [1, 0, 1, 0.5], [0, 0, 1, 0]],
  T: [[0, 1, 1, 1], [0.5, 0, 0.5, 1]],
  X: [[0, 0, 1, 1], [0, 1, 1, 0]],
};

/** On the sedan: an illuminated sign across the roof. */
function taxi(kit: Kit): void {
  const z = 0.42;
  for (const x of [-0.22, 0.22]) kit.box([0.09, 0.06, 0.16], [x, 1.48, z], M.black, 0.015);
  kit.box([0.66, 0.035, 0.24], [0, 1.515, z], M.black, 0.014);
  kit.box([0.60, 0.19, 0.18], [0, 1.625, z], M.sign, 0.05);
  kit.box([0.52, 0.028, 0.15], [0, 1.725, z], M.black, 0.012);
  if (kit.level < 2) {
    kit.word('TAXI', [0, 1.622, z + 0.092], 0.12, M.gloss, true);
    kit.word('TAXI', [0, 1.622, z - 0.092], 0.12, M.gloss, false);
  } else {
    for (const side of [-1, 1]) kit.box([0.42, 0.09, 0.008], [0, 1.622, z + side * 0.092], M.gloss, 0);
  }
}

/** On the van: a giant cone on the roof, a serving hatch with an awning, a sign over the back doors. */
function iceCream(kit: Kit): void {
  const { level } = kit;
  const z = 0.75;
  // A stand that sits on the roof rack and takes the point of the cone.
  kit.box([1.0, 0.07, 0.9], [0, 2.43, z], M.cream, 0.03);
  kit.lathe([[0, 2.45], [0.24, 2.45], [0.21, 2.53], [0.11, 2.58], [0, 2.58]], [0, 0, z], M.chrome);
  const radius = (y: number) => 0.09 + ((y - 2.54) / 0.58) * 0.27;
  kit.lathe([[0, 2.54], [0.09, 2.54], [radius(3.12), 3.12]], [0, 0, z], M.waffle, 28);
  if (level < 2) kit.lathe([[0.355, 3.09], [0.39, 3.11], [0.395, 3.16], [0.37, 3.19], [0, 3.19]], [0, 0, z], M.waffle, 28);
  if (level === 0) {
    // The crossed ridges of the waffle.
    const count = 7;
    for (const way of [-1, 1]) {
      for (let i = 0; i < count; i++) {
        const path = [0, 1, 2, 3].map((k): Vec3 => {
          const y = 2.56 + (k / 3) * 0.52;
          const a = (i / count) * 2 * Math.PI + way * (k / 3) * 2.2;
          return [Math.cos(a) * radius(y), y, z + Math.sin(a) * radius(y)];
        });
        kit.tube(path, 0.012, M.waffleDark, 4);
      }
    }
  }
  kit.ball(0.37, [0, 3.34, z], M.strawberry, 0.86);
  kit.ball(0.27, [0.02, 3.67, z + 0.01], M.vanilla, 0.9);
  if (level === 0) {
    // Melted rim of the lower scoop.
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * 2 * Math.PI + 0.3;
      const drop = 0.04 + 0.05 * ((i * 5) % 3) * 0.5;
      kit.ball(0.085, [Math.cos(a) * 0.31, 3.22 - drop / 2, z + Math.sin(a) * 0.31], M.strawberry, 0.8 + drop * 5);
    }
    kit.tube([[0.04, 3.92, z], [0.07, 4.02, z + 0.01], [0.13, 4.06, z + 0.03]], 0.012, M.waffleDark, 5);
  }
  kit.ball(0.085, [0.04, 3.92, z], M.cherry);

  // Serving hatch on the right flank, which leans in towards the roof.
  const lean: Vec3 = [0, 0, 0.075];
  const flank = (y: number) => 1.02 - (y - 1.15) * 0.075;
  kit.box([0.03, 0.66, 1.34], [flank(1.53) - 0.004, 1.53, 0.95], M.hatch, 0.008, lean);
  if (level < 2) for (const y of [1.18, 1.88]) kit.box([0.06, 0.07, 1.46], [flank(y) + 0.005, y, 0.95], M.white, 0.02, lean);
  if (level < 2) for (const dz of [-0.7, 0.04, 0.7]) kit.box([0.05, 0.66, dz === 0.04 ? 0.035 : 0.07], [flank(1.53) + 0.008, 1.53, 0.95 + dz], M.white, 0.012, lean);
  if (level === 0) {
    // Behind the glass: jars of toppings on two shelves, and the board of flavours.
    const at = (y: number, dz: number): Vec3 => [flank(y) + 0.012, y, 0.95 + dz];
    for (const [shelf, colors] of [[1.62, [M.strawberry, M.waffle, M.cherry, M.cream]], [1.34, [M.vanilla, M.cherry, M.waffleDark, M.strawberry]]] as const) {
      kit.box([0.016, 0.022, 0.58], at(shelf, -0.33), M.chrome, 0, lean);
      for (const [i, color] of colors.entries()) {
        kit.box([0.012, 0.13, 0.09], at(shelf + 0.077, -0.52 + i * 0.128), color, 0.004, lean);
        kit.box([0.016, 0.025, 0.07], at(shelf + 0.152, -0.52 + i * 0.128), M.chrome, 0, lean);
      }
    }
    kit.box([0.012, 0.4, 0.5], at(1.58, 0.38), M.black, 0.005, lean);
    for (const [i, color] of [M.strawberry, M.vanilla, M.waffle].entries()) {
      kit.box([0.008, 0.07, 0.07], [flank(1.69 - i * 0.11) + 0.02, 1.69 - i * 0.11, 1.2], color, 0, lean);
      kit.box([0.008, 0.035, 0.24], [flank(1.69 - i * 0.11) + 0.02, 1.69 - i * 0.11, 1.39], M.white, 0, lean);
    }
  }
  if (level < 2) kit.box([0.16, 0.04, 1.5], [flank(1.13) + 0.05, 1.13, 0.95], M.chrome, 0.014);
  // One plain awning far away.
  const slats = level < 2 ? 8 : 1;
  for (let i = 0; i < slats; i++) {
    const at = 0.95 - 0.76 + (i + 0.5) * (1.52 / slats);
    const color = i % 2 || level === 2 ? M.cream : M.pink;
    kit.box([0.34, 0.03, 1.52 / slats - 0.004], [flank(1.96) + 0.11, 1.965, at], color, 0.008, [0, 0, -0.42]);
    if (level < 2) kit.box([0.025, 0.09, 1.52 / slats - 0.02], [flank(1.96) + 0.265, 1.86, at], color, 0.008);
  }

  // A picture of what is sold, on the other flank.
  const left = (y: number) => -(1.02 - (y - 1.15) * 0.075) - 0.006;
  if (level < 2) {
    const cone = new LatheGeometry([new Vector2(0, -0.3), new Vector2(0.2, 0.14), new Vector2(0, 0.14)], level === 0 ? 12 : 6).scale(0.07, 1, 1);
    kit.add(cone, M.waffle, { at: [left(1.5), 1.45, 1.1] });
    for (const [y, dz, r, color] of [[1.66, -0.11, 0.14, M.strawberry], [1.66, 0.11, 0.14, M.vanilla], [1.83, 0, 0.14, M.pink]] as const) {
      kit.lathe([[0, -0.012], [r, -0.012], [r, 0.012], [0, 0.012]], [left(y), y, 1.1 + dz], color, 24, [0, 0, Math.PI / 2]);
    }
  }

  // Sign over the back doors.
  kit.box([1.36, 0.3, 0.05], [0, 2.17, 2.66], M.pink, 0.03);
  kit.box([1.26, 0.22, 0.02], [0, 2.17, 2.685], M.sign, 0.008);
  if (level < 2) kit.word('ICES', [0, 2.17, 2.699], 0.16, M.cherry);
  else kit.box([0.6, 0.12, 0.008], [0, 2.17, 2.699], M.cherry, 0);
  // The chime's horn.
  if (level < 2) kit.lathe([[0, 0.02], [0.035, 0.02], [0.04, 0.1], [0.12, 0.24], [0.105, 0.24], [0.03, 0.12], [0, 0.12]], [0.45, 2.55, -0.25], M.chrome, 18, [-Math.PI / 2, 0, 0]);
  if (level < 2) kit.box([0.06, 0.14, 0.08], [0.45, 2.46, -0.32], M.black);
}

/** On the pickup: light bar, crane with its hook, and the lift that carries the front wheels of the car behind. */
function tow(kit: Kit): void {
  const { level } = kit;
  const [bx, by, bz] = BEACON;
  // Light bar on the cab roof.
  if (level < 2) for (const x of [-0.48, 0.48]) kit.box([0.08, 0.13, 0.12], [x, 1.8, bz], M.black, 0.02);
  kit.box([1.22, 0.05, 0.24], [0, 1.865, bz], M.black, 0.018);
  kit.box([0.5, 0.11, 0.2], [-bx, by, bz], M.beaconLeft, 0.045);
  kit.box([0.5, 0.11, 0.2], [bx, by, bz], M.beaconRight, 0.045);
  if (level < 2) kit.box([0.11, 0.1, 0.18], [0, by - 0.008, bz], M.chrome, 0.025);

  // A guard behind the cab.
  for (const x of [-0.78, 0.78]) kit.rod([x, 1.18, 1.02], [x, 1.72, 1.02], 0.035, M.gloss);
  kit.rod([-0.8, 1.72, 1.02], [0.8, 1.72, 1.02], 0.035, M.gloss);
  if (level < 2) kit.rod([-0.78, 1.46, 1.02], [0.78, 1.46, 1.02], 0.022, M.gloss);

  // The crane: a turntable in the bed, two legs, the jib and its ram.
  kit.box([0.9, 0.3, 0.5], [0, 0.89, 1.4], M.paint, 0.05);
  for (const x of [-0.3, 0.3]) kit.girder([x, 0.92, 1.25], [x * 0.35, 1.78, 1.95], 0.09, 0.09, M.paint);
  kit.girder([0, 1.0, 1.32], [0, 2.14, 3.02], 0.17, 0.2, M.paint);
  if (level < 2) {
    kit.rod([0, 0.85, 2.05], [0, 1.2, 2.04], 0.075, M.black);
    kit.rod([0, 1.2, 2.04], [0, 1.52, 2.03], 0.045, M.chrome);
  }
  // Warning bands near the tip.
  for (let i = 0; i < (level < 2 ? 4 : 0); i++) {
    const t = 0.66 + i * 0.075;
    kit.box([0.18, 0.21, 0.07], [0, 1.0 + 1.14 * t, 1.32 + 1.7 * t], i % 2 ? M.black : M.warn, 0.008, [-0.59, 0, 0]);
  }
  if (level < 2) kit.rod([-0.11, 2.14, 3.04], [0.11, 2.14, 3.04], 0.085, M.metal, 16);
  // Cable down to the nose of the car, with the hook.
  kit.rod([0, 2.12, 3.12], [0, 1.02, 3.2], 0.014, M.black, 6);
  if (level < 2) kit.box([0.1, 0.14, 0.08], [0, 0.99, 3.2], M.warn, 0.025);
  if (level === 0) kit.tube([[0, 0.93, 3.2], [0, 0.85, 3.2], [0, 0.81, 3.25], [0, 0.83, 3.3], [0, 0.88, 3.3]], 0.022, M.metal, 8);

  // Tool boxes on the sides of the bed.
  for (const x of [-0.8, 0.8]) {
    kit.box([0.3, 0.24, 0.86], [x, 1.31, 1.75], M.gloss, 0.04);
    if (level < 2) kit.box([0.31, 0.02, 0.87], [x, 1.37, 1.75], M.chrome, 0.006);
  }
  // Striped board on the tailgate.
  if (level < 2) for (let i = 0; i < 9; i++) kit.box([0.17, 0.09, 0.05], [-0.68 + i * 0.17, 1.27, 2.62], i % 2 ? M.black : M.warn, 0.008);
  else kit.box([1.53, 0.09, 0.05], [0, 1.27, 2.62], M.warn);

  // The lift: a beam under the tail, a cross bar and a cradle round each front wheel of the car behind.
  kit.girder([0, 0.44, 2.3], [0, 0.17, 3.82], 0.22, 0.12, M.black);
  kit.box([1.9, 0.09, 0.14], [0, 0.14, 3.82], M.black, 0.025);
  if (level < 2) for (const x of [-0.82, 0.82]) {
    for (const dz of [-0.3, 0.3]) kit.box([0.32, 0.08, 0.09], [x, 0.19, 3.82 + dz], M.warn, 0.02);
    kit.box([0.07, 0.07, 0.66], [x + Math.sign(x) * 0.17, 0.16, 3.82], M.black, 0.02);
  }
}

/** On the van: a lit sign along the roof and one over the back doors; the flanks are painted in the shader. */
function parcel(kit: Kit): void {
  const { level } = kit;
  const z = 1.0;
  if (level < 2) for (const at of [0.2, 1.8]) kit.box([0.22, 0.14, 0.14], [0, 2.47, at], M.black, 0.03);
  if (level < 2) kit.box([1.5, 0.04, 0.09], [0, 2.425, 0.2], M.metal, 0.012);
  if (level < 2) kit.box([1.5, 0.04, 0.09], [0, 2.425, 1.8], M.metal, 0.012);
  kit.box([0.15, 0.58, 2.22], [0, 2.77, z], M.gloss, 0.05);
  for (const x of [-0.078, 0.078]) kit.box([0.012, 0.5, 2.1], [x, 2.77, z], M.sign, 0.004);
  if (level < 2) kit.box([0.17, 0.035, 2.26], [0, 3.065, z], M.chrome, 0.012);
  if (level < 2) kit.box([1.3, 0.38, 0.06], [0, 2.28, 2.67], M.gloss, 0.03);
  kit.box([1.2, 0.3, 0.02], [0, 2.28, 2.705], M.sign, 0.006);
  if (level === 0) for (const x of [-0.52, 0.52]) kit.box([0.06, 0.06, 0.1], [x, 2.47, 2.62], M.black);
}

/** On the coupe: a wing, a splitter, skirts, big exhaust tips and the tubes of the underglow. */
function tuned(kit: Kit): void {
  const { level } = kit;
  for (const x of [-0.5, 0.5]) {
    kit.girder([x, 0.89, 1.93], [x, 1.27, 2.08], 0.045, 0.1, M.black);
    if (level === 0) kit.box([0.1, 0.025, 0.2], [x, 0.915, 1.93], M.black, 0.01);
  }
  kit.box([1.68, 0.04, 0.32], [0, 1.29, 2.11], M.gloss, 0.018, [-0.12, 0, 0]);
  if (level < 2) kit.box([1.68, 0.02, 0.04], [0, 1.318, 2.27], M.paint, 0.008);
  for (const x of [-0.855, 0.855]) kit.box([0.035, 0.17, 0.38], [x, 1.27, 2.1], M.paint, 0.016);
  // The splitter follows the round of the nose.
  const nose = (x: number) => -(2.3 - 0.06 - 0.42 * (Math.abs(x) / 0.95) ** 2.4);
  const across = level < 2 ? [-0.87, -0.66, -0.4, 0, 0.4, 0.66, 0.87] : [-0.87, 0, 0.87];
  const outline = new Shape([...across.map((x) => new Vector2(x, -nose(x) + 0.09)), ...[...across].reverse().map((x) => new Vector2(x, -nose(x) - 0.22))]);
  const lip = new ExtrudeGeometry(outline, { depth: 0.04, bevelEnabled: false });
  lip.deleteAttribute('uv');
  if (level < 2) kit.add(mergeVertices(lip).rotateX(-Math.PI / 2), M.black, { at: [0, 0.27, 0] });
  for (const x of [-0.9, 0.9]) {
    kit.box([0.1, 0.1, 1.86], [x, 0.36, 0], M.black, 0.035);
    if (level === 0) kit.box([0.13, 0.025, 1.7], [x * 1.012, 0.305, 0], M.gloss, 0.01);
    if (level < 2) kit.rod([x * 0.53, 0.42, 1.92], [x * 0.53, 0.42, 2.24], 0.075, M.chrome, 14);
    if (level === 0) kit.rod([x * 0.53, 0.42, 2.2], [x * 0.53, 0.42, 2.243], 0.055, M.black, 14);
  }
  for (const x of [-0.8, 0.8]) kit.box([0.04, 0.03, 1.9], [x, 0.29, 0], M.tube, 0);
  if (level === 2) return;
  kit.box([1.3, 0.03, 0.04], [0, 0.28, -1.93], M.tube, 0);
  kit.box([1.3, 0.03, 0.04], [0, 0.3, 1.9], M.tube, 0);
}

/** An upturned canoe: a hull lofted over its length, closed underneath. */
function hull(level: number, out: boolean): BufferGeometry {
  const [long, round] = [[24, 12, 8][level]!, [14, 8, 5][level]!];
  const positions: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= long; i++) {
    const t = (i / long) * 2 - 1;
    const half = 0.45 * Math.max(0, 1 - Math.abs(t) ** 2.4) ** 0.8 + 0.006;
    const low = CANOE.gunwale(t);
    for (let k = 0; k <= round; k++) {
      const a = (k / round) * Math.PI;
      const rise = out ? Math.sin(a) ** 0.75 * (CANOE.keel(t) - low) : 0;
      positions.push(-Math.cos(a) * half, low + rise + (out ? 0 : 0.012), CANOE.middle + t * CANOE.half);
    }
  }
  for (let i = 0; i < long; i++) {
    for (let k = 0; k < round; k++) {
      const a = i * (round + 1) + k;
      const b = a + round + 1;
      // The hull looks out, the floor under it looks down.
      index.push(a, b, b + 1, a, b + 1, a + 1);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}
const CANOE = {
  middle: 0.45,
  half: 1.82,
  gunwale: (t: number) => 1.805 - 0.09 * Math.abs(t) ** 5,
  keel: (t: number) => 2.2 - 0.11 * Math.abs(t) ** 4,
};

/** On the SUV: a canoe on two bars across the roof rails, strapped down and tied to the bonnet, with its paddle. */
function canoe(kit: Kit): void {
  const { level } = kit;
  const { middle, half, gunwale, keel } = CANOE;
  for (const z of [-0.02, 1.34]) {
    kit.box([1.56, 0.04, 0.09], [0, 1.775, z], M.black, 0.015);
    // The roof falls to the front, so those feet are longer.
    const roof = z < 0.5 ? 1.595 : 1.685;
    if (level < 2) for (const x of [-0.665, 0.665]) kit.box([0.08, 1.77 - roof, 0.11], [x, (roof + 1.77) / 2, z], M.black, 0.015);
    // Over the hull and down to the bar.
    const t = (z - middle) / half;
    const wide = 0.45 * (1 - Math.abs(t) ** 2.4) ** 0.8 + 0.018;
    const points = level < 2 ? 9 : 5;
    const over = Array.from({ length: points }, (_, i): readonly [number, number] => {
      const a = (i / (points - 1)) * Math.PI;
      return [-Math.cos(a) * wide, gunwale(t) + Math.sin(a) ** 0.75 * (keel(t) - gunwale(t) + 0.012)];
    });
    kit.strap([[-wide - 0.05, 1.78], ...over, [wide + 0.05, 1.78]], z, 0.05, M.strap);
    if (level === 0) kit.box([0.025, 0.07, 0.07], [wide + 0.035, 1.815, z], M.buckle, 0.008);
  }
  kit.add(hull(level, true), M.hull);
  kit.add(hull(level, false), M.inside);
  const steps = [12, 8, 4][level]!;
  const along = (x: (t: number) => number, y: (t: number) => number) =>
    Array.from({ length: steps + 1 }, (_, i): Vec3 => {
      const t = (i / steps) * 2 - 1;
      return [x(t), y(t), middle + t * half];
    });
  for (const side of [-1, 1]) kit.tube(along((t) => side * (0.45 * Math.max(0, 1 - Math.abs(t) ** 2.4) ** 0.8 + 0.008), gunwale), 0.022, M.wood, 6);
  if (level < 2) kit.tube(along(() => 0, (t) => keel(t) + 0.004), 0.014, M.wood, 5);
  // Both stems, from the keel down to the gunwales.
  for (const t of [-1, 1]) kit.rod([0, keel(t) + 0.004, middle + t * half], [0, gunwale(t), middle + t * half], 0.018, M.wood, 6);
  // The paddle beside it.
  kit.rod([0.62, 1.815, -0.35], [0.62, 1.815, 1.35], 0.017, M.wood, 8);
  kit.box([0.15, 0.028, 0.46], [0.63, 1.815, 1.56], M.blade, 0.012);
  if (level < 2) kit.box([0.09, 0.03, 0.04], [0.62, 1.815, -0.37], M.wood, 0.012);
  // The bow line.
  if (level < 2) {
    for (const x of [-0.6, 0.6]) kit.rod([0, gunwale(-1) + 0.06, middle - half], [x, 0.96, -2.02], 0.008, M.blade, 4);
    for (const x of [-0.6, 0.6]) kit.box([0.08, 0.05, 0.08], [x, 0.955, -2.02], M.black, 0.015);
  }
}

/** On the sedan: a mattress that sags over both ends of the roof, strapped through the windows. */
function mattress(kit: Kit): void {
  const { level } = kit;
  const [y, z] = [1.615, 0.22];
  const droop = (x: number, along: number) => 0.13 * Math.abs(along / 1.02) ** 2.4 + 0.05 * Math.abs(x / 0.74) ** 3;
  kit.soft([1.48, 0.27, 2.04], [0, y, z], M.ticking, 0.075, (v) => {
    v.y -= droop(v.x, v.z);
  });
  // Piping round both faces.
  if (level === 0) {
    for (const face of [-0.1, 0.1]) {
      const ring: Vec3[] = [];
      for (const [x0, z0, x1, z1] of [[-1, -1, 1, -1], [1, -1, 1, 1], [1, 1, -1, 1], [-1, 1, -1, -1]] as const) {
        for (let i = 0; i < 5; i++) {
          const [x, along] = [(x0 + ((x1 - x0) * i) / 5) * 0.722, (z0 + ((z1 - z0) * i) / 5) * 1.002];
          ring.push([x, y + face - droop(x, along), z + along]);
        }
      }
      kit.tube([...ring, ring[0]!], 0.014, M.strap, 5);
    }
  }
  for (const at of [-0.38, 0.86]) {
    const along = at - z;
    const top = (x: number): readonly [number, number] => [x, y + 0.14 - droop(x, along)];
    const roof = at < 0 ? 1.2 : 1.27;
    const over = level < 2 ? [-0.71, -0.45, 0, 0.45, 0.71] : [-0.71, 0.71];
    const under = y - 0.09 - droop(0.74, along);
    kit.strap([[-0.665, roof], [-0.748, under], ...over.map(top), [0.748, under], [0.665, roof]], at, 0.06, M.strap);
    if (level < 2) kit.box([0.09, 0.025, 0.08], [0.3, y + 0.148 - droop(0.3, along), at], M.buckle, 0.008);
  }
}

/** On the van: a whole living box behind the cab, with a bed over it, windows, a door, an awning and a ladder. */
function camper(kit: Kit): void {
  const { level } = kit;
  const side = 1.11;
  kit.extrude(
    [[-0.44, 1.14], [2.64, 1.14], [2.74, 1.24], [2.74, 2.92], [2.62, 3.04], [-1.35, 3.04], [-1.66, 2.94], [-1.77, 2.68], [-1.66, 2.44], [-1.42, 2.31], [-0.44, 2.29]],
    2 * side,
    M.paint,
    0.075,
  );
  /** A window on a flank: seal, pane and a bright catch. */
  const pane = (x: number, z: number, y: number, long: number, tall: number, glass: Surface = M.glass) => {
    const out = Math.sign(x);
    if (level < 2) kit.box([0.035, tall + 0.07, long + 0.07], [x + out * 0.004, y, z], M.black, 0.016);
    kit.box([0.014, tall, long], [x + out * 0.022, y, z], glass, 0.006);
    if (level === 0) kit.box([0.012, 0.025, long * 0.3], [x + out * 0.032, y - tall / 2 + 0.035, z], M.chrome, 0);
  };
  pane(-side, 0.35, 2.12, 0.78, 0.46);
  pane(-side, 2.0, 2.12, 0.62, 0.42, M.hatch);
  pane(side, 1.75, 2.12, 0.8, 0.46, M.hatch);
  if (level < 2) for (const x of [-side, side]) pane(x, -1.12, 2.72, 0.5, 0.22);
  // The door on the kerb side, with its window, handle and step.
  if (level < 2) {
    for (const z of [0.0, 0.72]) kit.box([0.02, 1.42, 0.022], [side + 0.004, 1.95, z], M.black, 0);
    for (const y of [1.24, 2.66]) kit.box([0.02, 0.022, 0.74], [side + 0.004, y, 0.36], M.black, 0);
    pane(side, 0.36, 2.27, 0.42, 0.42);
    kit.box([0.04, 0.035, 0.13], [side + 0.014, 1.76, 0.62], M.chrome, 0.012);
    kit.box([0.22, 0.05, 0.6], [1.12, 0.52, 0.36], M.metal, 0.016);
  }
  // A rolled awning over the door.
  kit.rod([side + 0.035, 2.82, -0.2], [side + 0.035, 2.82, 2.5], 0.07, M.white, 12);
  if (level < 2) for (const z of [-0.2, 2.5]) kit.box([0.16, 0.17, 0.07], [side + 0.035, 2.82, z], M.black, 0.025);
  // Rear window, lamps high up, ladder and spare wheel.
  if (level < 2) kit.box([0.82, 0.48, 0.04], [-0.26, 2.3, 2.745], M.black, 0.02);
  kit.box([0.74, 0.40, 0.02], [-0.26, 2.3, 2.768], M.hatch, 0.006);
  if (level < 2) kit.box([0.025, 0.4, 0.012], [-0.26, 2.3, 2.782], M.black, 0);
  for (const x of [-0.94, 0.94]) {
    if (level < 2) kit.box([0.09, 0.16, 0.035], [x, 2.78, 2.75], M.black, 0.012);
    kit.box([0.06, 0.12, 0.02], [x, 2.78, 2.772], M.lamp, 0.006);
  }
  for (const x of [0.46, 0.8]) kit.tube([[x, 1.24, 2.8], [x, 2.92, 2.8], [x, 3.12, 2.72], [x, 3.12, 2.56]], 0.018, M.chrome, 6);
  if (level < 2) for (let i = 0; i < 6; i++) kit.rod([0.46, 1.36 + i * 0.29, 2.8], [0.8, 1.36 + i * 0.29, 2.8], 0.014, M.chrome, 6);
  const tyre: [number, number][] = [[0.14, -0.08], [0.27, -0.09], [0.32, -0.04], [0.32, 0.04], [0.27, 0.09], [0.14, 0.08]];
  kit.lathe(tyre, [-0.45, 1.56, 2.82], M.black, 24, [Math.PI / 2, 0, 0]);
  kit.lathe([[0, -0.02], [0.17, -0.02], [0.17, 0.06], [0.09, 0.09], [0, 0.09]], [-0.45, 1.56, 2.78], M.metal, 16, [Math.PI / 2, 0, 0]);
  // On the roof: hatches, a solar panel, a box.
  for (const z of [0.0, 1.55]) kit.box([0.52, 0.08, 0.5], [0, 3.07, z], M.white, 0.035);
  if (level < 2) kit.box([1.3, 0.035, 0.66], [0, 3.075, 2.3], M.solar, 0.01);
  kit.box([0.9, 0.16, 0.7], [0.3, 3.11, -0.8], M.white, 0.07);
}

/** The parts appended to a body, for one level of detail. */
export function partsOf(body: string, level: number): Part[] {
  const builders: Readonly<Record<string, readonly (readonly [Style, (kit: Kit) => void])[]>> = {
    sedan: [[STYLE.taxi, taxi], [STYLE.mattress, mattress]],
    van: [[STYLE.icecream, iceCream], [STYLE.parcel, parcel], [STYLE.camper, camper]],
    pickup: [[STYLE.towtruck, tow]],
    coupe: [[STYLE.tuner, tuned]],
    suv: [[STYLE.canoe, canoe]],
  };
  return (builders[body] ?? []).flatMap(([style, build]) => {
    const kit = new Kit(level, style);
    build(kit);
    return kit.parts;
  });
}

/** Furthest any part reaches from the origin along an axis: the positions of the body must be able to hold it. */
export function reachOf(parts: readonly Part[]): number {
  let reach = 0;
  for (const { geometry } of parts) for (const v of geometry.getAttribute('position').array) reach = Math.max(reach, Math.abs(v));
  return reach;
}

/** Copies the stored numbers of an attribute, interleaved or not, into every `step`th place of `into` from `first`. */
function copy(geometry: BufferGeometry, name: string, into: Int16Array | Uint8Array, first: number, step: number, scale = 1): void {
  const attribute = geometry.getAttribute(name);
  const [array, stride, offset]: [TypedArray, number, number] =
    attribute instanceof InterleavedBufferAttribute ? [attribute.data.array, attribute.data.stride, attribute.offset] : [attribute.array, attribute.itemSize, 0];
  for (let i = 0; i < attribute.count; i++) {
    for (let k = 0; k < attribute.itemSize; k++) into[i * step + first + k] = scale === 1 ? array[i * stride + offset + k]! : Math.round(array[i * stride + offset + k]! * scale);
  }
}

const byte = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255);
const short = (v: number) => Math.round(Math.min(1, Math.max(-1, v)) * 32767);

/**
 * A body with parts appended, and its positions stored at `to` metres for 1 instead of `from`, so that all levels and
 * the glass of a body can share their instance matrices.
 */
export function withParts(source: BufferGeometry, from: number, to: number, parts: readonly Part[]): BufferGeometry {
  const own = source.getAttribute('position').count;
  const count = own + parts.reduce((sum, p) => sum + p.geometry.getAttribute('position').count, 0);
  // Per vertex: position, glow, normal, extra.
  const shorts = new Int16Array(count * 8);
  const col = new Uint8Array(count * 4);
  const mat = new Uint8Array(count * 4);
  copy(source, 'position', shorts, 0, 8, from / to);
  copy(source, '_glow', shorts, 3, 8);
  copy(source, 'normal', shorts, 4, 8);
  copy(source, '_extra', shorts, 7, 8);
  copy(source, '_col', col, 0, 4);
  copy(source, '_mat', mat, 0, 4);
  const index = Array.from(source.index!.array);
  let at = own;
  for (const { geometry, surface: [color, paint, rough, metal, kind], style } of parts) {
    const position = geometry.getAttribute('position');
    const normal = geometry.getAttribute('normal');
    geometry.computeBoundingBox();
    const { min, max } = geometry.boundingBox!;
    for (let i = 0; i < position.count; i++) {
      const v = at + i;
      for (let k = 0; k < 3; k++) {
        shorts[v * 8 + k] = short(position.getComponent(i, k) / to);
        shorts[v * 8 + 4 + k] = short(normal.getComponent(i, k));
      }
      shorts[v * 8 + 7] = short(-style / TAGS);
      col.set([(color >> 16) & 255, (color >> 8) & 255, color & 255, byte(paint)], v * 4);
      // Shade as the bake gives the bodies: under sides and the foot of a part get less sky.
      const foot = Math.min(1, (position.getY(i) - min.y) / Math.max(0.01, Math.min(0.12, max.y - min.y)));
      const open = (0.72 + 0.28 * foot) * (1 + 0.35 * Math.min(0, normal.getY(i)));
      mat.set([byte(rough), byte(metal), byte(open), kind * 20], v * 4);
    }
    const own_ = geometry.index;
    for (let i = 0; i < (own_ ? own_.count : position.count); i++) index.push(at + (own_ ? own_.getX(i) : i));
    at += position.count;
  }
  const out = new BufferGeometry();
  const data = new InterleavedBuffer(shorts, 8);
  out.setAttribute('position', new InterleavedBufferAttribute(data, 3, 0, true));
  out.setAttribute('normal', new InterleavedBufferAttribute(data, 3, 4, true));
  out.setAttribute('_col', new BufferAttribute(col, 4, true));
  out.setAttribute('_mat', new BufferAttribute(mat, 4, true));
  out.setAttribute('_glow', new InterleavedBufferAttribute(data, 1, 3, true));
  out.setAttribute('_extra', new InterleavedBufferAttribute(data, 1, 7, true));
  out.setIndex(new BufferAttribute(count > 65535 ? new Uint32Array(index) : new Uint16Array(index), 1));
  return out;
}
