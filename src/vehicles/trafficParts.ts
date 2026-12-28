import {
  BoxGeometry, BufferAttribute, BufferGeometry, CatmullRomCurve3, CylinderGeometry, InterleavedBuffer, InterleavedBufferAttribute, LatheGeometry, SphereGeometry,
  TubeGeometry, Vector2, Vector3, type TypedArray,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Vec3 } from '../core/types';

/*
 * What a vehicle carries on top of a shared body: a roof sign, a cone, a crane. The parts are built here in code, in
 * metres and in the space of that body, and appended to its geometry at load time with the same vertex attributes.
 * Each vertex is tagged with the style that shows it, and the vertex shader folds away all others. So a type with parts
 * of its own draws with the fleets of its body and adds no draw call.
 */

/** Which vehicle of a body an instance is. 0 is the body as it is. */
export const STYLE = { plain: 0, taxi: 1, icecream: 2, towtruck: 3, rust: 4 } as const;
export type Style = (typeof STYLE)[keyof typeof STYLE];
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

/** The parts appended to a body, for one level of detail. */
export function partsOf(body: string, level: number): Part[] {
  const builders: Readonly<Record<string, readonly (readonly [Style, (kit: Kit) => void])[]>> = {
    sedan: [[STYLE.taxi, taxi]],
    van: [[STYLE.icecream, iceCream]],
    pickup: [[STYLE.towtruck, tow]],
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
