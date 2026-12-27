import { Color, type BufferGeometry } from 'three';
import type { Rng } from '../../core/rng';
import { finishLine } from '../../core/finishLine';
import { LAYER } from '../../core/stages';
import type { GameContext, SurfaceExtension } from '../../core/types';
import { Batch, type Placed } from '../shared/batch';
import type { SnowField } from './field';
import { SNOW_LIGHT_GLSL, softenCarLight, type SunUniforms } from './light';

interface Prop extends Placed {
  /** Node in the model files; those that have levels end in _0 and _1. */
  readonly node: string;
}

const WHITE = new Color(1, 1, 1);
const JACKETS = [0xb3261e, 0x1f4e8c, 0xd98a1f, 0x2d6b4a, 0x5b3a7a, 0x20242b, 0xc7c2b6, 0x8c2f55, 0x3a7f8f].map((c) => new Color(c));
const PEOPLE = ['watching', 'filming', 'cheering', 'pockets', 'waving', 'folded', 'mug', 'peering'];
const BOULDER_KINDS = [['a', 0.1], ['b', 0.17], ['c', 0.2], ['d', 0.28], ['e', 0.25]] as const;

/** Everything a rally puts beside its road. Worked out once, from the corners of the route. */
function planProps(ctx: GameContext, field: SnowField): Prop[] {
  const { track } = ctx;
  const props: Prop[] = [];
  const end = track.length;
  const finish = finishLine(track);
  /** `out` is metres past the road edge. */
  const put = (node: string, s: number, side: number, out: number, yaw: number, scale = 1, tint = WHITE, sink = 0.05) => {
    const x = side * (track.halfWidth(Math.min(end - 1, Math.max(0, s))) + out);
    props.push({ node, s, x, y: field.height(s, x) - sink, yaw, scale, tint });
  };
  const onLake = (s: number) => field.profile(s).lake > 0.02;

  for (let s = -40, i = 0; s < end + 120; s += 22, i++) {
    if (!onLake(s)) put('marker_pole', s, i % 2 ? 1 : -1, 1.5, 0);
    else put('marker_pole', s, i % 2 ? 1 : -1, 0.4, 0);
  }

  const crowd = (s: number, side: number, count: number, rng: Rng, out = 9.2) => {
    for (let k = -1; k * 4 < count * 0.8 + 4; k++) put(rng.chance(0.6) ? 'mesh_barrier' : 'course_tape', s + k * 4, side, out - 1.3, Math.PI / 2);
    for (let i = 0; i < count; i++) {
      const at = s - 2 + i * 0.85 + rng.range(-0.3, 0.3);
      put(`${rng.pick(PEOPLE)}`, at, side, out + rng.range(0, 1) ** 2 * 3, side * -(Math.PI / 2) + side * rng.range(0.2, 1), rng.range(0.94, 1.06), rng.pick(JACKETS), 0.12);
    }
  };

  track.corners.forEach((corner, n) => {
    const rng = ctx.rng.fork('corner', n);
    const outside = corner.angle > 0 ? -1 : 1;
    const way = corner.angle > 0 ? 'right' : 'left';
    const level = corner.radius < 58 ? 3 : corner.radius < 95 ? 2 : 1;
    put(`arrow_${way}_${level}`, corner.from - 34, -outside, 2.6, 0);
    for (let s = corner.from + 8; s < corner.apex + 16; s += 13) put(`arrow_${way}_${level}`, s, outside, 3.2, outside * -0.35, 1.1);
    if (level > 1) {
      for (let i = 0; i < 4; i++) put(rng.chance(0.5) ? 'tyre_stack' : 'straw_bale', corner.apex - 5 + i * 1.6, -outside, 0.9, rng.range(-0.4, 0.4) + Math.PI / 2);
      crowd(corner.apex + rng.range(2, 14), outside, 6 + rng.int(9), rng);
    }
    if (n % 2 === 0) {
      put('marshal_post', corner.from - 12, outside, 9.5, outside * -0.9);
      if (rng.chance(0.6)) put('snowmobile', corner.from - 17, outside, 10.5, rng.range(0, 6));
    }
  });

  const finish = finishLine(track);
  const gate = ctx.rng.fork('gates');
  for (const [node, s] of [['arch_start', 2], ['arch_finish', finish]] as const) {
    props.push({ node, s, x: 0, y: 0, yaw: 0, scale: 1, tint: WHITE });
    crowd(s + 7, 1, 18, gate, 8.4);
    crowd(s + 5, -1, 14, gate, 8.4);
    put('timing_hut', s - 6, 1, 9.5, -1.2);
    put('snowmobile', s - 11, -1, 9.5, 2.1);
  }

  // Behind the finish: marshals slow the cars down, and at the end they stop between the service vans.
  const stop = ctx.rng.fork('stop');
  crowd(finish + 34, -1, 16, stop, 8.4);
  put('marshal_post', finish + 70, -1, 9.5, 0.9);
  put('marshal_post', finish + 150, 1, 9.5, -0.9);
  for (let s = finish + 60; s < end - 176; s += 4) put('course_tape', s, 1, 8, Math.PI / 2);
  for (const side of [-1, 1]) {
    for (let s = end - 156; s < end - 14; s += 7) put('straw_bale', s, side, 1.4, Math.PI / 2 + stop.range(-0.15, 0.15));
    put('timing_hut', end - 150, side, 11, side * -1.5);
    put('snowmobile', end - 141, side, 9.5, stop.range(0, 6));
    // Mechanics between their vans.
    for (let i = 0; i < 9; i++) put(stop.pick(PEOPLE), end - 134 + i * 13 + stop.range(-2, 2), side, stop.range(7.6, 9), side * -(Math.PI / 2) + stop.range(-0.9, 0.9), stop.range(0.94, 1.06), stop.pick(JACKETS), 0.02);
  }

  const fence = ctx.rng.fork('fences');
  for (let s = 60; s < end; s += fence.range(150, 330)) {
    const side = fence.chance(0.5) ? 1 : -1;
    const length = fence.range(24, 72);
    for (let d = 0; d < length; d += 4) if (!onLake(s + d) && s + d < finish - 20) put('fence', s + d, side, 8.4, Math.PI / 2, 1, WHITE, 0.15);
  }

  const rocks = ctx.rng.fork('boulders');
  for (let s = -80; s < end + 500; s += 3.4) {
    const [present, side, out, pick, yaw, size] = [rocks.next(), rocks.next(), rocks.next(), rocks.next(), rocks.next(), rocks.next()] as const;
    const p = field.profile(s);
    // They lie in fields, with bare stretches between.
    const field_ = field.forest(s * 1.7 + 900, side * 40);
    if (present > 0.12 + 0.6 * field_) continue;
    let left = pick;
    const kind = BOULDER_KINDS.find(([, share]) => (left -= share) <= 0) ?? BOULDER_KINDS[4];
    const metres = 7.4 + 26 * out * out + p.shore;
    const x = (side < 0.5 ? -1 : 1) * (p.half + metres);
    if (Math.abs(x) > p.room[x < 0 ? 0 : 1] - 3 || (p.apron > 0.05 && Math.abs(x) < p.half + 21)) continue;
    props.push({ node: `boulder_${kind[0]}`, s, x, y: field.height(s, x) - 0.12, yaw: yaw * 6.283, scale: 0.75 + 0.8 * size, tint: WHITE });
  }
  return props.sort((a, b) => a.s - b.s);
}

const EXTENSION = (sun: SunUniforms): SurfaceExtension => ({
  key: 'snow-prop',
  patch(shader) {
    Object.assign(shader.uniforms, sun);
    shader.vertexShader = /* glsl */ `
      attribute vec3 color;
      attribute vec4 _mask;
      uniform float uTime;
      varying vec3 vPaint;
      varying vec2 vKind;
    ` + shader.vertexShader.replace('#include <begin_vertex>', /* glsl */ `#include <begin_vertex>
      vPaint = color * mix(vec3(1.0), instanceColor.rgb, _mask.r);
      vKind = _mask.gb;
      transformed.y += _mask.a * 0.05 * sin(uTime * 5.0 + instanceMatrix[3].x * 3.0 + position.x * 4.0);
      transformed.z += _mask.a * 0.06 * sin(uTime * 6.3 + instanceMatrix[3].z + position.x * 5.0);`);
    shader.fragmentShader = SNOW_LIGHT_GLSL.head + softenCarLight(shader.fragmentShader, 'mix(0.4, 0.09, vKind.y)')
      .replace('void main() {', 'varying vec3 vPaint;\nvarying vec2 vKind;\nvoid main() {')
      .replace('#include <color_fragment>', 'diffuseColor.rgb = vPaint;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = max(0.2, vKind.x);')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nsnowGlow = vKind.y;')
      .replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>\n${SNOW_LIGHT_GLSL.direct}`);
  },
});

const REFILL = 8;
/** Metres at which the simpler level takes over, and at which small things are left out. */
const SIMPLER = 24;
const SHADOWS = 60;

export function createRoadside(ctx: GameContext, field: SnowField, sun: SunUniforms, nodes: ReadonlyMap<string, BufferGeometry>): (playerS: number) => void {
  const props = planProps(ctx, field);
  const material = ctx.surfaces.standard({ roughness: 1 }, 'surface', EXTENSION(sun), 'rigid');
  const depth = ctx.surfaces.depth(undefined, 'rigid');
  const batches = new Map<string, { near: Batch; far: Batch | null; shade: Batch }>();
  const counts = new Map<string, number>();
  for (const { node } of props) counts.set(node, (counts.get(node) ?? 0) + 1);
  for (const [node, count] of counts) {
    const fine = nodes.get(`${node}_0`) ?? nodes.get(node);
    if (!fine) {
      console.warn(`snow map: no model named ${node}`);
      continue;
    }
    const coarse = nodes.get(`${node}_1`);
    const room = Math.min(count, 220);
    batches.set(node, {
      near: new Batch(ctx, fine, material, room, LAYER.DETAIL),
      far: coarse ? new Batch(ctx, coarse, material, room, LAYER.DETAIL) : null,
      shade: new Batch(ctx, coarse ?? fine, material, room, LAYER.SHADOW_ONLY, depth),
    });
  }
  const all = [...batches.values()].flatMap(({ near, far, shade }) => (far ? [near, far, shade] : [near, shade]));
  let filledAt = Number.NaN;
  let filledOrigin = Number.NaN;
  return (playerS) => {
    const at = Math.floor(playerS / REFILL) * REFILL;
    if (at === filledAt && ctx.space.originS === filledOrigin) return;
    filledAt = at;
    filledOrigin = ctx.space.originS;
    for (const batch of all) batch.begin();
    for (const prop of props) {
      const ahead = prop.s - playerS;
      if (ahead < -40) continue;
      if (ahead > 420) break;
      const batch = batches.get(prop.node);
      if (!batch) continue;
      const z = ctx.space.toZ(prop.s);
      if (ahead > -14) (batch.far && ahead > SIMPLER ? batch.far : batch.near).add(prop, z);
      if (ahead < SHADOWS) batch.shade.add(prop, z);
    }
    for (const batch of all) batch.commit();
  };
}
