import { Color, type BufferGeometry } from 'three';
import type { Rng } from '../../core/rng';
import { finishLine } from '../../core/finishLine';
import { LAYER } from '../../core/stages';
import type { MakeStandIn } from '../../core/standIns';
import type { GameContext, SurfaceExtension } from '../../core/types';
import { Batch, type Placed } from '../shared/batch';
import type { SnowField } from './field';
import { planHarbour } from './harbour';
import { landmarkExtension } from './landmark';
import { SNOW_LIGHT_GLSL, softenCarLight, type SunUniforms } from './light';

export interface Prop extends Placed {
  /** Node in the model files; those that have levels end in _0 and _1. */
  readonly node: string;
}

const WHITE = new Color(1, 1, 1);
/** Metres ahead at which things are still drawn; the lighthouse is seen from afar. */
const REACH = 420;
const FAR: Readonly<Record<string, number>> = { lighthouse: 820, gate_start: 640, gate_finish: 640 };
const FARTHEST = Math.max(...Object.values(FAR));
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
    if (!onLake(s)) put('marker_post', s, i % 2 ? 1 : -1, 1.5, 0);
    else put('marker_post', s, i % 2 ? 1 : -1, 0.4, 0);
  }

  /** Spectators: a few at a rope with a fire, the others on timber stands behind them. */
  const crowd = (s: number, side: number, count: number, rng: Rng, out = 9.2) => {
    const towards = side * -(Math.PI / 2);
    const person = (at: number, metres: number, up: number, turn: number) => {
      const x = side * (track.halfWidth(Math.min(end - 1, Math.max(0, at))) + metres);
      props.push({ node: rng.pick(PEOPLE), s: at, x, y: field.height(at, x) + up, yaw: towards + turn, scale: rng.range(0.94, 1.06), tint: rng.pick(JACKETS) });
    };
    const stands = Math.max(1, Math.round(count / 9));
    const long = stands * 7.4;
    for (let k = 0; k * 4 < long + 4; k++) put('rope_rail', s - 4 + k * 4, side, out - 1.3, Math.PI / 2);
    for (let k = 0; k < stands; k++) {
      const at = s + k * 7.4;
      const x = side * (track.halfWidth(Math.min(end - 1, Math.max(0, at))) + out + 2.4);
      const y = field.height(at, x);
      props.push({ node: 'stand', s: at, x, y, yaw: towards, scale: 1, tint: WHITE });
      for (let i = 0; i < 6; i++) {
        const step = rng.int(3);
        const along = -2.5 + i + rng.range(-0.25, 0.25);
        props.push({ node: rng.pick(PEOPLE), s: at + along, x: x + side * (-0.8 + step * 0.85), y: y + 0.4 + step * 0.45, yaw: towards + rng.range(-0.4, 0.4), scale: rng.range(0.94, 1.06), tint: rng.pick(JACKETS) });
      }
    }
    put('fire_basket', s - 5.2, side, out + 0.6, 0);
    for (let i = 0; i < count - stands * 6; i++) {
      const angle = i * 1.9;
      person(s - 5.2 + 1.3 * Math.cos(angle), out + 0.6 + 1.3 * Math.sin(angle), -0.08, rng.range(-1.4, 1.4));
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
      for (let i = 0; i < 4; i++) put('straw_bale', corner.apex - 5 + i * 1.6, -outside, 0.9, rng.range(-0.4, 0.4) + Math.PI / 2);
      crowd(corner.apex + rng.range(2, 14), outside, 6 + rng.int(9), rng);
    }
    if (n % 2 === 0) {
      put('marshal_post', corner.from - 12, outside, 9.5, outside * -0.9);
      if (rng.chance(0.6)) put('snowmobile', corner.from - 17, outside, 10.5, rng.range(0, 6));
    }
  });

  const gate = ctx.rng.fork('gates');
  for (const [node, s] of [['gate_start', 2], ['gate_finish', finish]] as const) {
    props.push({ node, s, x: 0, y: 0, yaw: 0, scale: 1, tint: WHITE });
    crowd(s + 7, 1, 18, gate, 8.4);
    crowd(s + 5, -1, 14, gate, 8.4);
    put('lodge', s - 6, 1, 9.5, -1.2);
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
    put('lodge', end - 150, side, 11, side * -1.5);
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

  // Groves of bare birches, where the spruces leave room, and timber waiting to be fetched.
  const groves = ctx.rng.fork('groves');
  for (let s = -60; s < end + 380; s += groves.range(9, 24)) {
    const side = groves.chance(0.5) ? 1 : -1;
    const count = 4 + groves.int(8);
    const middle = groves.range(2, 15);
    for (let i = 0; i < count; i++) {
      const at = s + groves.range(-9, 9);
      const [out, node, yaw, scale] = [middle + groves.range(-7, 9), groves.chance(0.6) ? 'birch_a' : 'birch_b', groves.range(0, 6.28), groves.range(0.75, 1.2)] as const;
      const p = field.profile(at);
      const x = side * (p.half + p.shore + track.runoff + 1.4 + Math.max(0, out));
      if (Math.abs(x) > p.room[x < 0 ? 0 : 1] - 3 || (p.apron > 0.05 && Math.abs(x) < p.half + 21)) continue;
      props.push({ node, s: at, x, y: field.height(at, x) - 0.1, yaw, scale, tint: WHITE });
    }
  }
  for (let s = 230; s < finish - 60; s += groves.range(240, 420)) if (!onLake(s)) put('log_stack', s, groves.chance(0.5) ? 1 : -1, 10.5, Math.PI / 2 + groves.range(-0.2, 0.2), 1, WHITE, 0.2);

  props.push(...planHarbour(ctx));

  const rocks = ctx.rng.fork('boulders');
  for (let s = -80; s < end + 500; s += 3.4) {
    const [present, side, out, pick, yaw, size] = [rocks.next(), rocks.next(), rocks.next(), rocks.next(), rocks.next(), rocks.next()] as const;
    const p = field.profile(s);
    // They lie in fields, with bare stretches between.
    const field_ = field.forest(s * 1.7 + 900, side * 40);
    if (present > 0.06 + 0.3 * field_) continue;
    let left = pick;
    const kind = BOULDER_KINDS.find(([, share]) => (left -= share) <= 0) ?? BOULDER_KINDS[4];
    const metres = 7.4 + 26 * out * out + p.shore;
    const x = (side < 0.5 ? -1 : 1) * (p.half + metres);
    if (Math.abs(x) > p.room[x < 0 ? 0 : 1] - 3 || (p.apron > 0.05 && Math.abs(x) < p.half + 21)) continue;
    props.push({ node: `boulder_${kind[0]}`, s, x, y: field.height(s, x) - 0.12, yaw: yaw * 6.283, scale: 0.75 + 0.8 * size, tint: WHITE });
  }
  return props.sort((a, b) => a.s - b.s);
}

/** Course boards and markers: they throw headlights back, and stand out by themselves in falling snow. */
const SIGNS = /^(arrow_|marker_post)/;

/** Added after emissivemap_fragment. Low beams end below the boards, so without this they would be dark at night. */
const SIGN_LIGHT = /* glsl */ `
  float signFar = length(vViewPosition);
  totalEmissiveRadiance += vPaint * (1.0 - vKind.y) * (uCarNight * 0.85 * smoothstep(190.0, 25.0, signFar) + (1.0 - uCarNight) * uSignDay);
`;

const EXTENSION = (sun: SunUniforms, signDay: number | null): SurfaceExtension => ({
  key: signDay === null ? 'snow-prop' : 'snow-sign',
  // render would switch the light of the signs off by day.
  ownLights: signDay !== null,
  patch(shader) {
    if (signDay !== null) {
      shader.uniforms['uSignDay'] = { value: signDay };
      shader.fragmentShader = 'uniform float uSignDay;\n' + shader.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${SIGN_LIGHT}`);
    }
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

export function createRoadside(ctx: GameContext, field: SnowField, sun: SunUniforms, nodes: ReadonlyMap<string, BufferGeometry>, { cloud = 0, night = 0 } = {}): (playerS: number) => void {
  const props = planProps(ctx, field);
  const plain = ctx.surfaces.standard({ roughness: 1 }, 'surface', EXTENSION(sun, null), 'rigid');
  const signs = ctx.surfaces.standard({ roughness: 1 }, 'surface', EXTENSION(sun, 0.06 + 0.2 * cloud), 'rigid');
  const landmark = ctx.surfaces.standard({ roughness: 1 }, 'surface', landmarkExtension(EXTENSION(sun, null), 1.25 + 0.6 * night), 'rigid');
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
    const material = SIGNS.test(node) ? signs : node === 'lighthouse' ? landmark : plain;
    const room = Math.min(count, 260);
    const near = new Batch(ctx, fine, material, room, LAYER.DETAIL);
    // The reflections get by with the far shape, while that is on trial (core/standIns.ts).
    if (coarse) near.mesh.userData['standIn'] = (() => ({ geometry: coarse })) satisfies MakeStandIn;
    batches.set(node, {
      near,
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
      if (ahead > FARTHEST) break;
      if (ahead > (FAR[prop.node] ?? REACH)) continue;
      const batch = batches.get(prop.node);
      if (!batch) continue;
      const z = ctx.space.toZ(prop.s);
      if (ahead > -14) (batch.far && ahead > SIMPLER ? batch.far : batch.near).add(prop, z);
      if (ahead < SHADOWS) batch.shade.add(prop, z);
    }
    for (const batch of all) batch.commit();
  };
}
