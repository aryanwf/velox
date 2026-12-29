/**
 * The spoilers that are not in the car files: a low lip, a ducktail, a street wing on two stands and a racing wing with
 * end plates, built here and fitted to each car's tail. In the space of the car, with the attributes of the models.
 */
import { BufferAttribute, BufferGeometry, ShapeUtils, Vector2, Vector3 } from 'three';
import { mergeGeometries, mergeVertices, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { SpoilerDesign, VehicleModelId } from '../core/vehicleConfig';
import type { WheelLevel } from './wheelShapes';
import { LONGEST_EDGE, refine, type DentRanges } from './damage';
import { BLACK_ZONE, PLATE_ZONE, SPOILER_ZONE } from './heroMaterial';
import { DECKS, FITS, type Deck, type Resting, type Winged } from './spoilerFits';

type Point = readonly [x: number, y: number, z: number];

/** Metres between the depths of a deck table. */
export const DEPTHS = [0, 0.03, 0.07, 0.12, 0.18, 0.25, 0.33, 0.42] as const;

/** The two neighbours of `at` in a rising list, and how far it is from the first to the second. */
export function between(list: readonly number[], at: number): [number, number, number] {
  let i = 1;
  while (i < list.length - 1 && list[i]! < at) i++;
  return [i - 1, i, Math.min(1, Math.max(0, (at - list[i - 1]!) / (list[i]! - list[i - 1]!)))];
}

/** Where the deck ends behind `x`, metres. */
export function deckEnd({ x: xs, end }: Deck, x: number): number {
  const [a, b, t] = between(xs, Math.abs(x));
  return end[a]! + (end[b]! - end[a]!) * t;
}

/** Height of the deck at a place. Beyond its end it stays at the height of the end. */
export function deckY(deck: Deck, x: number, z: number): number {
  const [a, b, t] = between(deck.x, Math.abs(x));
  const along = (i: number): number => {
    const depth = Math.max(0, deck.end[i]! - z);
    const [c, d, u] = between(DEPTHS, depth);
    return deck.y[i]![c]! + (deck.y[i]![d]! - deck.y[i]![c]!) * u;
  };
  // Each column is read at its own end, so that the edge of the deck is followed where it is curved.
  const shift = deckEnd(deck, x);
  const at = (i: number): number => {
    const zi = z + (deck.end[i]! - shift);
    const depth = deck.end[i]! - zi;
    return depth < 0 ? deck.y[i]![0]! : along(i);
  };
  return at(a) + (at(b) - at(a)) * t;
}

/**
 * A skin through closed rings of as many points each, closed at both ends. A point given twice in a ring makes a sharp
 * edge there anyway; other edges are sharp where the faces meet at more than 50 degrees.
 */
export function skin(rings: readonly (readonly Point[])[], zone: number, ao: (p: Point) => number): BufferGeometry {
  const n = rings[0]!.length;
  const position: number[] = [];
  const index: number[] = [];
  for (const ring of rings) for (const p of ring) position.push(...p);
  for (let i = 0; i < rings.length - 1; i++) {
    for (let k = 0; k < n; k++) {
      const a = i * n + k;
      const b = i * n + ((k + 1) % n);
      index.push(a, b, a + n, b, b + n, a + n);
    }
  }
  // The ends: triangles in the plane that the ring is seen widest from.
  for (const [at, ring, turn] of [[0, rings[0]!, true], [(rings.length - 1) * n, rings[rings.length - 1]!, false]] as const) {
    const area = [0, 1, 2].map((axis) => {
      const [u, v] = [(axis + 1) % 3, (axis + 2) % 3];
      return Math.abs(ring.reduce((sum, p, i) => sum + p[u]! * ring[(i + 1) % n]![v]! - ring[(i + 1) % n]![u]! * p[v]!, 0));
    });
    const drop = area.indexOf(Math.max(...area));
    const [u, v] = [0, 1, 2].filter((axis) => axis !== drop) as [number, number];
    const flat = ring.map((p) => new Vector2(p[u]!, p[v]!));
    for (const [a, b, c] of ShapeUtils.triangulateShape(flat, [])) {
      // Wound like the skin beside it: along the ring at the far end, against it at the near one.
      const forward = (flat[b!]!.x - flat[a!]!.x) * (flat[c!]!.y - flat[a!]!.y) - (flat[b!]!.y - flat[a!]!.y) * (flat[c!]!.x - flat[a!]!.x) > 0;
      const along = ShapeUtils.isClockWise(flat) !== forward;
      if (along !== turn) index.push(at + a!, at + b!, at + c!);
      else index.push(at + a!, at + c!, at + b!);
    }
  }
  // Outwards, whichever way the rings run: the volume inside is then positive.
  let volume = 0;
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
  for (let i = 0; i < index.length; i += 3) {
    a.fromArray(position, index[i]! * 3);
    b.fromArray(position, index[i + 1]! * 3);
    c.fromArray(position, index[i + 2]! * 3);
    volume += a.dot(b.cross(c));
  }
  if (volume < 0) for (let i = 0; i < index.length; i += 3) [index[i + 1], index[i + 2]] = [index[i + 2]!, index[i + 1]!];

  const rough = new BufferGeometry();
  rough.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  rough.setIndex(index);
  const geometry = mergeVertices(toCreasedNormals(rough, (50 * Math.PI) / 180), 1e-5);
  const at = geometry.getAttribute('position');
  const count = at.count;
  const uv1 = new Float32Array(count * 2);
  const uv2 = new Float32Array(count * 2);
  for (let i = 0; i < count; i++) {
    uv1[i * 2] = zone / 32;
    // No dirt of seams, no worn edges: see vertex_masks() in tools/blender/carlib.py.
    uv1[i * 2 + 1] = 1;
    uv2[i * 2] = ao([at.getX(i), at.getY(i), at.getZ(i)]);
    uv2[i * 2 + 1] = 1;
  }
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(count * 2), 2));
  geometry.setAttribute('uv1', new BufferAttribute(uv1, 2));
  geometry.setAttribute('uv2', new BufferAttribute(uv2, 2));
  return geometry;
}

/** How finely each level is built: stations across, points along a section. */
export const FINE: Readonly<Record<WheelLevel, { readonly span: number; readonly chord: number; readonly stand: number }>> = {
  '': { span: 30, chord: 12, stand: 6 },
  mid_: { span: 16, chord: 7, stand: 3 },
  far_: { span: 8, chord: 4, stand: 1 },
};

/** 0..1 for i of n, crowded towards both ends, where the shape turns. */
export const eased = (i: number, n: number): number => 0.5 - 0.5 * Math.cos((Math.PI * i) / n);

/** Across the car from -half to half, finer towards the ends. */
export const stations = (half: number, n: number): number[] => Array.from({ length: n + 1 }, (_, i) => -half + 2 * half * (0.35 * eased(i, n) + 0.65 * (i / n)));

/** How full a part is at x: 1 in the middle, rounded off over the last `over` metres to `least` at the tip. */
export const towardsTip = (x: number, half: number, over: number, least: number): number => {
  const t = Math.min(1, Math.max(0, (Math.abs(x) - (half - over)) / over));
  return least + (1 - least) * Math.sqrt(1 - t * t);
};

/** How deep the underside of a part that lies on the body is let into it, so that no slit shows. */
const SUNK = 0.006;

/**
 * An even curve a + bx² + cx⁴ as close to `values` at `xs` as there is one. A trailing edge drawn along it does not
 * wobble with every change in the body under it.
 */
export function evened(xs: readonly number[], values: readonly number[]): (x: number) => number {
  const rows = xs.map((x) => [1, x * x, x * x * x * x]);
  const m = [0, 1, 2].map((i) => [0, 1, 2, 3].map((j) => rows.reduce((sum, row, k) => sum + row[i]! * (j < 3 ? row[j]! : values[k]!), 0)));
  for (let i = 0; i < 3; i++) {
    for (let k = 0; k < 3; k++) {
      if (k === i) continue;
      const share = m[k]![i]! / m[i]![i]!;
      for (let j = i; j < 4; j++) m[k]![j]! -= share * m[i]![j]!;
    }
  }
  const [a, b, c] = [0, 1, 2].map((i) => m[i]![3]! / m[i]![i]!) as [number, number, number];
  return (x) => a + b * x * x + c * x * x * x * x;
}

/** A lip or a ducktail: thin at its front, rising to a rounded edge over the end of the deck. */
function resting(deck: Deck, fit: Resting, level: WheelLevel): BufferGeometry[] {
  const { span, chord: n } = FINE[level];
  const covered = deck.x.filter((x) => x <= fit.half + 0.05).length;
  const xs = deck.x.slice(0, covered);
  const endAt = evened(xs, deck.end.slice(0, covered));
  const topAt = evened(xs, deck.y.slice(0, covered).map((column) => column[1]!));
  const rings = stations(fit.half, span).map((x) => {
    const full = towardsTip(x, fit.half, fit.tip, 0.12);
    const end = endAt(x) - fit.back - (1 - full) * fit.chord * 0.25;
    const front = end - fit.chord * (0.45 + 0.55 * full);
    const height = fit.height * full;
    const edge = Math.min(fit.edge, height * 0.8) * 0.5;
    const rear = end + fit.over * full;
    // How far the trailing edge stands above the deck under it.
    const lift = Math.max(edge * 2.2, topAt(x) + height - deckY(deck, x, end));
    const ring: Point[] = [];
    // The top, from the front edge to the trailing edge: hollow, so that it grows out of the deck.
    for (let i = 0; i <= n; i++) {
      const s = i / n;
      const z = front + (rear - edge - front) * s;
      ring.push([x, deckY(deck, x, z) + 0.0015 + (lift - 0.0015) * s ** fit.curve, z]);
    }
    const top = ring[ring.length - 1]![1];
    // The trailing edge, rounded.
    for (const turn of [45, 90, 135]) {
      const a = (turn * Math.PI) / 180;
      ring.push([x, top - edge + edge * Math.cos(a), rear - edge + edge * Math.sin(a)]);
    }
    ring.push([x, top - 2 * edge, rear - edge]);
    // The back face, down to the deck just inside its end, and the underside along the deck to the front.
    const foot = end - fit.tuck * full;
    for (let i = 0; i <= n; i++) {
      const z = foot + (front - foot) * (i / n);
      ring.push([x, deckY(deck, x, z) - SUNK, z]);
    }
    return ring;
  });
  return [skin(rings, SPOILER_ZONE, ([x, y, z]) => (y < deckY(deck, x, z) - 0.001 ? 0.8 : 1))];
}

/**
 * The section of a wing at `u` from the front (0) to the back (1) of a chord of 1, hung upside down to press the car on
 * the road: how far the middle line bows down, and half the thickness there.
 */
const section = (u: number, thick: number, bow: number): [mid: number, half: number] => [
  -bow * 4 * u * (1 - u),
  5 * thick * (0.2969 * Math.sqrt(u) - 0.126 * u - 0.3516 * u * u + 0.2843 * u * u * u - 0.1036 * u * u * u * u),
];

interface Blade {
  readonly chord: number;
  /** Angle of attack: the trailing edge is this much higher, radians. */
  readonly rake: number;
  readonly thick: number;
  /** z of the middle of the chord and height of the blade there, in the middle of the car. */
  readonly at: number;
  readonly height: number;
}

/** A point of the blade's skin at u along the chord: above (1) or below (-1). */
function onBlade({ chord, rake, thick, at, height }: Blade, u: number, side: 1 | -1, scale = 1): [y: number, z: number] {
  const [mid, half] = section(u, thick, 0.035);
  // A thin trailing edge still has some body.
  const y = (mid + side * Math.max(half, 0.008 * u)) * chord * scale;
  const z = (u - 0.5) * chord * scale;
  return [height + y * Math.cos(rake) + z * Math.sin(rake), at + z * Math.cos(rake) - y * Math.sin(rake)];
}

function blade(shape: Blade, x: number, n: number, scale = 1, lower = 0): Point[] {
  const ring: Point[] = [];
  for (let i = n; i >= 0; i--) {
    const [y, z] = onBlade(shape, eased(i, n), 1, scale);
    ring.push([x, y - lower, z]);
  }
  for (let i = 1; i < n; i++) {
    const [y, z] = onBlade(shape, eased(i, n), -1, scale);
    ring.push([x, y - lower, z]);
  }
  return ring;
}

/** A wing on two stands, with or without end plates. */
function wing(deck: Deck, fit: Winged, level: WheelLevel): BufferGeometry[] {
  const { span, chord: n, stand: levels } = FINE[level];
  const at = deckEnd(deck, 0) - fit.ahead - fit.chord / 2;
  // Read at the stands: the middle of the hypercar has a spine.
  const height = deckY(deck, fit.stand, at) + fit.clear;
  const shape: Blade = { chord: fit.chord, rake: fit.rake, thick: fit.thick, at, height };
  const plates = fit.plate !== null;
  // Without plates the tips are rounded off and bent a little down.
  const full = (x: number) => (plates ? 1 : towardsTip(x, fit.half, 0.09, 0.3));
  const bent = (x: number) => (plates ? 0 : fit.droop * Math.max(0, (Math.abs(x) - fit.half * 0.55) / (fit.half * 0.45)) ** 2);
  const parts = [skin(stations(fit.half, span).map((x) => blade(shape, x, n, full(x), bent(x))), SPOILER_ZONE, () => 1)];

  /**
   * A flat strut that tapers and leans back from what it stands on, at `ground`, to the underside of the blade. It meets
   * the two at zFoot and zTop.
   */
  const strut = (x: number, zFoot: number, zTop: number, chord: number, thick: number, ground: (x: number, z: number) => number) => {
    const rings: Point[][] = [];
    for (let l = 0; l <= levels + 1; l++) {
      // The first ring is the foot, flared and let into what is under it; the second just above it.
      const t = l === 0 ? 0 : l === 1 ? 0.06 : 0.06 + 0.94 * ((l - 1) / levels);
      const half = (thick / 2) * (l === 0 ? 1.7 : 1);
      const long = ((chord * (1 - 0.3 * t)) / 2) * (l === 0 ? 1.18 : 1);
      // Swept: rearward with height, fastest at the foot.
      const z = zFoot + (zTop - zFoot) * (1 - (1 - t) ** 1.6);
      const ring: Point[] = [];
      for (let k = 0; k < 2 * n; k++) {
        const a = (k / (2 * n)) * 2 * Math.PI;
        // Rounded in front and behind, flat at the sides.
        const dz = Math.cos(a) * long;
        const dx = Math.sign(Math.sin(a)) * Math.abs(Math.sin(a)) ** 0.5 * half;
        const foot = ground(x + dx, z + dz) - SUNK;
        const u = Math.min(0.92, Math.max(0.08, (zTop + dz - at) / fit.chord + 0.5));
        const under = onBlade(shape, u, -1)[0] - bent(x) + 0.006;
        ring.push([x + dx, foot + (under - foot) * t, z + dz]);
      }
      rings.push(ring);
    }
    parts.push(skin(rings, BLACK_ZONE, ([, y]) => (y > height - 0.06 ? 0.7 : 1)));
  };
  for (const side of [-1, 1]) {
    strut(side * fit.stand, at + fit.standFoot, at + fit.standTop, fit.standChord, fit.standThick, (x, z) => deckY(deck, x, z));
  }
  // The hypercar's spine ends under the blade: a third, short strut takes it up.
  if (fit.spine) strut(0, fit.spine.z, fit.spine.z + 0.012, 0.06, 0.016, () => fit.spine!.top);

  if (fit.plate) {
    const { tall, long, thick, drop } = fit.plate;
    for (const side of [-1, 1]) {
      // An outline in (z, y) with rounded corners, a little lower behind the blade than ahead of it.
      const corners: readonly (readonly [number, number])[] = [[-0.5, 0.42], [0.5, 0.5], [0.5, -0.42], [0.16, -0.5], [-0.5, -0.16]];
      const outline: [number, number][] = [];
      corners.forEach((corner, i) => {
        const [prev, next] = [corners[(i + corners.length - 1) % corners.length]!, corners[(i + 1) % corners.length]!];
        const steps = level === '' ? 4 : level === 'mid_' ? 2 : 1;
        const toward = (to: readonly [number, number]): [number, number] => {
          const [dz, dy] = [(to[0] - corner[0]) * long, (to[1] - corner[1]) * tall];
          const share = Math.min(0.45, 0.018 / Math.hypot(dz, dy));
          return [corner[0] * long + dz * share, corner[1] * tall + dy * share];
        };
        const [from, to, mid] = [toward(prev), toward(next), [corner[0] * long, corner[1] * tall]];
        for (let k = 0; k <= steps; k++) {
          const t = k / steps;
          outline.push([0, 1].map((j) => (1 - t) ** 2 * from[j]! + 2 * t * (1 - t) * mid[j]! + t ** 2 * to[j]!) as [number, number]);
        }
      });
      // Through its thickness: the faces drawn in a little, so that the edge is round.
      const rings = [[-0.5, 0.94], [-0.2, 1], [0.2, 1], [0.5, 0.94]].map(([w, size]) =>
        outline.map(([z, y]): Point => [side * (fit.half + thick / 2 - 0.002) + w! * thick, height - drop + y * size!, at + z * size!]));
      parts.push(skin(rings, PLATE_ZONE, () => 1));
    }
  }
  return parts;
}

/** With no edge too long to follow a dent from the start, so that readying a car for dents has nothing left to do here. */
export function shortenEdges(shape: BufferGeometry): void {
  refine(shape, LONGEST_EDGE.near);
  const split = shape.userData['dents'] as DentRanges | undefined;
  if (!split) return;
  shape.setIndex(new BufferAttribute(shape.index!.array.slice(split[2], split[2] + split[3]), 1));
  shape.setDrawRange(0, Infinity);
  shape.userData = {};
}

const made = new Map<string, BufferGeometry>();

/** One design on one car, at one level of detail. Built when first asked for and then kept. */
export function spoilerShape(model: VehicleModelId, design: SpoilerDesign, level: WheelLevel): BufferGeometry {
  const key = `${model} ${design} ${level}`;
  let shape = made.get(key);
  if (!shape) {
    const deck = DECKS[model];
    const fits = FITS[model];
    const parts = design === 'lip' || design === 'ducktail' ? resting(deck, fits[design]!, level) : wing(deck, fits[design], level);
    shape = mergeGeometries(parts) as BufferGeometry;
    // The player's car only: rivals split their own merged copies, and only the near ones.
    if (level === '') shortenEdges(shape);
    shape.computeBoundingBox();
    shape.computeBoundingSphere();
    made.set(key, shape);
  }
  return shape;
}
