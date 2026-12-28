import { BufferAttribute, InstancedBufferAttribute, InterleavedBuffer, InterleavedBufferAttribute, Mesh, Vector3, type BufferGeometry, type Object3D } from 'three';
import type { VehicleSpec } from '../core/types';

/** Room that dents leave around a tyre, metres. */
const CLEAR = 0.08;
/** How far a bumper can be pushed in: metres, and as a share of the body beyond the tyres. */
const DEEPEST = 0.2;
const DEEPEST_SHARE = 0.36;

/** What the dents need to know of a car: half width, half length, front axle, rear axle (z, - is ahead), largest tyre radius. */
export type DentShape = readonly [halfWidth: number, halfLength: number, front: number, rear: number, radius: number];

export function dentShape({ width, length, wheels }: Pick<VehicleSpec, 'width' | 'length' | 'wheels'>): DentShape {
  return [width / 2, length / 2, wheels[0]!.position[2], wheels[2]!.position[2], Math.max(...wheels.map(({ radius }) => radius))];
}

/** Metres that the front and the rear bumper give way at most, folds left out. */
export function crushOf([, halfLength, front, rear, radius]: DentShape): readonly [front: number, rear: number] {
  const depth = (beyond: number) => Math.min(DEEPEST, DEEPEST_SHARE * Math.max(0, beyond));
  return [depth(halfLength + front - radius - CLEAR), depth(halfLength - rear - radius - CLEAR)];
}

/** Edges longer than this cannot follow a dent in a door, metres: up close, and on rivals. */
export const LONGEST_EDGE = { near: 0.16, rival: 0.3 } as const;
/** Wheels, brakes and the steering wheel never dent. */
const TURNS = /(rims|tyres|disc|caliper|flap)_|steering/;

/** Where in the index the triangles of the model are, and where the split ones: userData.dents of a geometry. */
export type DentRanges = readonly [start: number, count: number, splitStart: number, splitCount: number];

export function dentRanges({ userData, index }: BufferGeometry): DentRanges {
  const ranges = userData['dents'] as DentRanges | undefined;
  if (ranges) return ranges;
  // A lighter list may lie behind the model's triangles: see lightShapes.ts.
  const count = (userData['light'] as DentRanges | undefined)?.[0] ?? index!.count;
  return [0, count, 0, count];
}

/**
 * Draws the split triangles of a geometry, which can follow a dent, or those of the model. Both are in the one index,
 * on the graphics card since the car was made ready, so changing over costs nothing. Nothing to do without splitting.
 */
export function showDents(geometry: BufferGeometry, split: boolean): void {
  const ranges = geometry.userData['dents'] as DentRanges | undefined;
  if (ranges) geometry.setDrawRange(ranges[split ? 2 : 0], ranges[split ? 3 : 1]);
}

/**
 * Makes a car ready for dents: see refine(). Takes some milliseconds, so it is done once per model, in the first frame
 * in which it drives, and never at a hit. Not needed any more once the models are exported with short edges.
 * The copies for far away are left alone.
 */
export function readyForDents(meshes: readonly Object3D[], spec: Pick<VehicleSpec, 'width' | 'length' | 'wheels'>, longest: number): void {
  const [halfWidth, , front, rear] = dentShape(spec);
  const at = new Vector3();
  for (const node of meshes) {
    if (!(node instanceof Mesh) || TURNS.test(node.name) || node.name.startsWith('far_')) continue;
    node.updateMatrix();
    refine(node.geometry, longest / node.scale.x, (x, y, z) => {
      at.set(x, y, z).applyMatrix4(node.matrix);
      if (at.y < 0.15) return 1;
      if (at.y > 1.15) return 2;
      if (at.z < front) return 3;
      if (at.z > rear) return 4;
      return Math.abs(at.x) < 0.42 * halfWidth ? 5 : 0;
    });
  }
}

/**
 * Splits long edges in place, so that a flat sheet bends together with the panel in front of it. New points lie in the
 * middle of an edge in every attribute, after the old ones, and the triangles of the model stay in front of the split ones
 * in the index: see showDents(). A light list behind the model's is split in the same way, into userData.light.
 * `region` tells where
 * a point lies: 0 where edges have to be short, or the number of a convex region where they may stay long. An edge stays
 * if both ends are in the same one. That is the same for both triangles on an edge, so no gap can open between them, and
 * with other shapes the splitting might never end. Returns the triangles added to the model's.
 */
export function refine(geometry: BufferGeometry, longest: number, region: (x: number, y: number, z: number) => number = () => 0): number {
  const at = geometry.getAttribute('position');
  const { index } = geometry;
  if (!index || geometry.userData['dents']) return 0;
  let place = new Float64Array(at.count * 4 + 300);
  let used = at.count;
  for (let i = 0; i < at.count; i++) {
    place[i * 3] = at.getX(i);
    place[i * 3 + 1] = at.getY(i);
    place[i * 3 + 2] = at.getZ(i);
  }
  const parents: [number, number][] = [];
  const middles = new Map<number, number>();
  const middle = (a: number, b: number): number => {
    // One number for the edge, exact as long as a mesh has fewer than 2^26 points. Much faster than a string.
    const key = a < b ? a * 0x4000000 + b : b * 0x4000000 + a;
    let i = middles.get(key);
    if (i === undefined) {
      i = used++;
      if (used * 3 > place.length) {
        const more = new Float64Array(place.length * 2);
        more.set(place);
        place = more;
      }
      middles.set(key, i);
      parents.push([a, b]);
      for (let k = 0; k < 3; k++) place[i * 3 + k] = (place[a * 3 + k]! + place[b * 3 + k]!) / 2;
    }
    return i;
  };
  const limit = longest * longest;
  /** Length squared, or 0 for an edge that stays. */
  const length = (a: number, b: number): number => {
    const x = place[a * 3]! - place[b * 3]!;
    const y = place[a * 3 + 1]! - place[b * 3 + 1]!;
    const z = place[a * 3 + 2]! - place[b * 3 + 2]!;
    const long = x * x + y * y + z * z;
    if (long <= limit) return 0;
    const from = region(place[a * 3]!, place[a * 3 + 1]!, place[a * 3 + 2]!);
    return from > 0 && from === region(place[b * 3]!, place[b * 3 + 1]!, place[b * 3 + 2]!) ? 0 : long;
  };
  const corners = index.array;
  const splitUp = (from: number, to: number): number[] => {
    const done: number[] = [];
    const todo: number[] = [];
    for (let i = from; i < to || todo.length > 0; ) {
      let a: number;
      let b: number;
      let c: number;
      if (todo.length > 0) {
        c = todo.pop()!;
        b = todo.pop()!;
        a = todo.pop()!;
      } else {
        a = corners[i++]!;
        b = corners[i++]!;
        c = corners[i++]!;
      }
      const ab = length(a, b);
      const bc = length(b, c);
      const ca = length(c, a);
      const most = Math.max(ab, bc, ca);
      if (most === 0) done.push(a, b, c);
      else if (most === ab) todo.push(a, middle(a, b), c, middle(a, b), b, c);
      else if (most === bc) todo.push(a, b, middle(b, c), a, middle(b, c), c);
      else todo.push(a, b, middle(c, a), middle(c, a), b, c);
    }
    return done;
  };
  const light = geometry.userData['light'] as DentRanges | undefined;
  const count = dentRanges(geometry)[1];
  const done = splitUp(0, count);
  const lightCount = light?.[1] ?? 0;
  const lightDone = light ? splitUp(light[0], light[0] + lightCount) : [];
  if (parents.length === 0) return 0;
  const added = done.length / 3 - count / 3;
  // It may have been drawn already. What is on the graphics card is freed, and sent again with the next frame.
  geometry.dispose();
  // The files are packed: buffers grow as they are, whatever types and strides they hold.
  const grown = new Map<object, InterleavedBuffer>();
  const grow = <T extends BufferAttribute | InterleavedBuffer>(source: T, stride: number) => {
    const array = new (source.array.constructor as new (length: number) => Float32Array)((at.count + parents.length) * stride);
    array.set((source.array as Float32Array).subarray(0, at.count * stride));
    parents.forEach(([a, b], i) => {
      for (let k = 0; k < stride; k++) array[(at.count + i) * stride + k] = (array[a * stride + k]! + array[b * stride + k]!) / 2;
    });
    return array;
  };
  for (const [name, attribute] of Object.entries(geometry.attributes)) {
    // One value per car, not per point.
    if (attribute instanceof InstancedBufferAttribute) continue;
    if (attribute instanceof InterleavedBufferAttribute) {
      const { data, itemSize, offset, normalized } = attribute;
      let buffer = grown.get(data);
      if (!buffer) grown.set(data, (buffer = new InterleavedBuffer(grow(data, data.stride), data.stride)));
      geometry.setAttribute(name, new InterleavedBufferAttribute(buffer, itemSize, offset, normalized));
    } else geometry.setAttribute(name, new BufferAttribute(grow(attribute as BufferAttribute, attribute.itemSize), attribute.itemSize, attribute.normalized));
  }
  // All in one buffer, no wider than it has to be: the model's, split, light, light and split.
  const size = count + done.length + lightCount + lightDone.length;
  const all = used > 0xffff ? new Uint32Array(size) : new Uint16Array(size);
  for (let i = 0; i < count; i++) all[i] = corners[i]!;
  all.set(done, count);
  const lightAt = count + done.length;
  if (light) {
    for (let i = 0; i < lightCount; i++) all[lightAt + i] = corners[light[0] + i]!;
    all.set(lightDone, lightAt + lightCount);
    geometry.userData['light'] = [lightAt, lightCount, lightAt + lightCount, lightDone.length] satisfies DentRanges;
  }
  geometry.setIndex(new BufferAttribute(all, 1));
  geometry.userData['dents'] = [0, count, count, done.length] satisfies DentRanges;
  showDents(geometry, false);
  return added;
}

/**
 * Dents as one function of the place on the car, for vertex and fragment shaders. Everything that is moved by it stays
 * together: panels, trim, lamps, glass and lettering. The code in front of it has to define
 *   vec4 dentBox()       half width, half length, front axle, rear axle
 *   vec2 dentMore()      tyre radius, worst hit
 *   float dentHit(int)   PlayerState.hits
 * Callers check dentMore().y first, so that an intact car pays for one comparison.
 */
export const DENTS = /* glsl */ `
float dentHash(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}
float dentNoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  vec2 e = vec2(0.0, 1.0);
  return mix(
    mix(mix(dentHash(i), dentHash(i + e.yxx), f.x), mix(dentHash(i + e.xyx), dentHash(i + e.yyx), f.x), f.y),
    mix(mix(dentHash(i + e.xxy), dentHash(i + e.yxy), f.x), mix(dentHash(i + e.xyy), dentHash(i + e.yyy), f.x), f.y),
    f.z);
}
float dentWave(float v) { return abs(fract(v) * 2.0 - 1.0); }
/**
 * Creased sheet metal: flat facets that meet in straight, sharp folds. x is the height 0..1, y is 1 right on a fold.
 * Waves in a few directions, bent a little so that no two creases run alike.
 */
vec2 dentFold(vec3 p) {
  // The same through the whole thickness of a flank, so that nothing behind the skin comes through it.
  p.x = clamp(p.x, -0.6 * dentBox().x, 0.6 * dentBox().x);
  vec3 q = p + 0.34 * vec3(dentNoise(p * 1.9 + 7.0), dentNoise(p * 1.9 + 31.0), dentNoise(p * 1.9 + 53.0));
  float a = dentWave(dot(q, vec3(0.9, 1.3, 1.1)));
  float b = dentWave(dot(q, vec3(-1.5, 0.8, 0.9)) + 0.3);
  float c = dentWave(dot(q, vec3(0.5, -1.7, 1.5)) + 0.7);
  float wide = min(max(a, b), max(b, c) * 0.75 + 0.25 * c);
  float d = dentWave(dot(q, vec3(3.1, 2.6, -3.7)));
  float e = dentWave(dot(q, vec3(-2.3, 4.4, 2.9)) + 0.45);
  float edge = min(abs(a - b), min(abs(b - c), 0.5 * abs(d - e) + 0.02));
  return vec2(wide * 0.8 + min(d, e) * 0.2, smoothstep(0.055, 0.01, edge));
}
/** 0 at the tyres .. 1 at the bumper, towards the nose and towards the tail. */
vec2 dentEnds(vec3 p) {
  vec4 box = dentBox();
  float tyre = dentMore().x + ${CLEAR.toFixed(3)};
  return clamp(vec2((box.z - p.z - tyre) / (box.y + box.z - tyre), (p.z - box.w - tyre) / (box.y - box.w - tyre)), 0.0, 1.0);
}
/** How badly the front, the side and the rear are hurt around a place, each 0..1. */
vec3 dentAt(vec3 p) {
  float across = p.x / dentBox().x;
  float right = smoothstep(-0.55, 0.55, across);
  vec3 hit = mix(vec3(dentHit(0), dentHit(2), dentHit(4)), vec3(dentHit(1), dentHit(3), dentHit(5)), right);
  vec2 ends = smoothstep(0.0, 1.0, dentEnds(p));
  // Doors and sills, but hardly the roof, and no wing above it.
  float height = 1.0 - 0.9 * smoothstep(0.7, 1.15, p.y);
  return hit * vec3(ends.x, (1.0 - ends.x) * (1.0 - ends.y) * smoothstep(0.42, 0.68, abs(across)) * height, ends.y);
}
/** The same in one number, for scrapes. */
float dentHurt(vec3 p) {
  vec3 hurt = dentAt(p);
  return clamp(hurt.x + hurt.y + hurt.z, 0.0, 1.0);
}
/** Where a point of the body goes, metres. \`height\` is dentFold(p).x; \`inside\` is 1 for the cabin: seats and dashboard stay,
 * but door panels right behind the skin have to go with it, or they would show through. */
vec3 dentMove(vec3 p, float height, float inside) {
  vec4 box = dentBox();
  float radius = dentMore().x;
  vec3 hurt = dentAt(p);
  float fold = height - 0.5;
  float side = p.x < 0.0 ? -1.0 : 1.0;
  vec2 beyond = vec2(box.y + box.z, box.y - box.w) - radius - ${CLEAR.toFixed(3)};
  vec2 crush = min(vec2(${DEEPEST.toFixed(3)}), ${DEEPEST_SHARE.toFixed(3)} * max(beyond, 0.0));
  float ends = hurt.x + hurt.z;
  vec3 move = vec3(0.0);
  move.z = hurt.x * (crush.x + 0.07 * fold) - hurt.z * (crush.y + 0.07 * fold);
  // Corners tuck in, bonnet and boot lid buckle.
  move.x = -side * ends * (0.035 + 0.05 * fold) * smoothstep(0.2, 1.0, abs(p.x) / box.x);
  move.y = ends * 0.04 * fold * smoothstep(0.45, 0.75, p.y);
  // Above the tyres there is room to bulge, but only upwards.
  float along = p.z / box.y;
  float right = smoothstep(-0.55, 0.55, p.x / box.x);
  float lids = mix(dentHit(0), dentHit(1), right) * smoothstep(-0.42, -0.72, along) + mix(dentHit(4), dentHit(5), right) * smoothstep(0.5, 0.78, along);
  move.y += lids * 0.06 * height * smoothstep(0.55, 0.75, p.y) * smoothstep(1.0, 0.7, abs(p.x) / box.x);
  // Doors give way less than bumpers, and nothing right beside a tyre does.
  float wheel = min(length(vec2(p.y - radius, p.z - box.z)), length(vec2(p.y - radius, p.z - box.w)));
  float gives = smoothstep(radius + 0.05, radius + 0.22, wheel);
  move.x -= side * mix(1.0, smoothstep(0.56, 0.68, abs(p.x) / box.x), inside) * hurt.y * gives * (0.045 + 0.07 * fold);
  return move;
}
/** 0 whole .. 1 smashed, for a lamp: all of it, on the side that was hit. */
float dentLamp(vec3 p) {
  int zone = (p.z < 0.0 ? 0 : 4) + (p.x < 0.0 ? 0 : 1);
  return smoothstep(0.45, 0.68, dentHit(zone));
}
/** 0 whole .. 1 crazed, for windows. A hard hit cracks the panes on its side of the car. */
float dentPane(vec3 p) {
  float along = p.z / dentBox().y;
  float right = smoothstep(-0.4, 0.4, p.x / dentBox().x);
  float front = mix(dentHit(0), dentHit(1), right) * smoothstep(0.15, -0.2, along);
  float flank = mix(dentHit(2), dentHit(3), right) * smoothstep(0.5, 0.8, abs(p.x) / dentBox().x);
  float rear = mix(dentHit(4), dentHit(5), right) * smoothstep(0.0, 0.35, along);
  return smoothstep(0.55, 1.0, max(front, max(flank, rear)));
}
/**
 * Distance to the nearest crack between shards of about 1 / \`scale\` metres. Straight lines: where two of a few waves are
 * equal. No loop, because compilers unroll those, and that took seconds at the start of a race.
 */
float dentShards(vec3 p, float scale) {
  vec3 q = p * scale + 0.30 * dentNoise(p * scale * 0.7 + 60.0);
  float a = dentWave(dot(q, vec3(0.41, 0.63, 0.29)));
  float b = dentWave(dot(q, vec3(-0.57, 0.31, 0.48)) + 0.3);
  float c = dentWave(dot(q, vec3(0.23, -0.52, 0.66)) + 0.7);
  return min(abs(a - b), min(abs(b - c), abs(c - a))) * 0.42 / scale;
}
/** Cracks in glass, 0..1. \`pixel\` is how much of the car one covers, metres. */
float dentCracks(vec3 p, float amount, float pixel) {
  float width = 0.0005 + pixel * 0.28;
  // Long cracks first, then small shards around the worst places.
  float line = smoothstep(width * 1.8, width * 0.6, dentShards(p, 4.2)) * smoothstep(0.75 - amount, 0.85 - amount, dentNoise(p * 2.1 + 40.0));
  float worst = smoothstep(1.02 - 0.55 * amount, 1.12 - 0.55 * amount, dentNoise(p * 2.8 + 90.0) + 0.1);
  if (worst > 0.0) line = max(line, 0.7 * worst * smoothstep(width * 1.8, width * 0.6, dentShards(p, 17.0)));
  // Each stretch catches the light differently. Finer than a pixel they turn into an even haze.
  return line * (0.25 + 0.75 * dentNoise(p * 9.0 + 130.0)) * mix(0.9, 0.35, smoothstep(0.002, 0.012, pixel));
}
`;
