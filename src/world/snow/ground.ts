import { BufferAttribute, BufferGeometry, Mesh, RepeatWrapping, TextureLoader, type Texture } from 'three';
import { LAYER } from '../../core/stages';
import type { GameContext, SurfaceExtension } from '../../core/types';
import looseUrl from './assets/loose.webp';
import packedUrl from './assets/packed.webp';
import treadUrl from './assets/tread.webp';
import { FIELD_GLSL, type SnowField } from './field';
import { SNOW_LIGHT_GLSL, softenCarLight, type SunUniforms } from './light';

export interface GroundTextures {
  readonly loose: Texture;
  readonly packed: Texture;
  readonly tread: Texture;
}

export async function loadGround(): Promise<GroundTextures> {
  const loader = new TextureLoader();
  const load = async (url: string) => {
    const texture = await loader.loadAsync(url);
    texture.wrapS = texture.wrapT = RepeatWrapping;
    texture.anisotropy = 16;
    return texture;
  };
  const [loose, packed, tread] = await Promise.all([looseUrl, packedUrl, treadUrl].map(load));
  return { loose: loose!, packed: packed!, tread: tread! };
}

/** Metres past the shore at which there is a column of vertices. */
const COLUMNS: number[] = [];
for (let d = 0; d < 200; d += d < 3 ? 0.25 : d < 6 ? 0.5 : d < 14 ? 1 : d < 38 ? 3 : d < 98 ? 10 : 40) COLUMNS.push(d);
COLUMNS.push(220);
const ICE_COLUMNS = 6;
const ROAD_COLUMNS = 8;
/** Rows move with the player in steps of this many metres, so that they always fall on the same spots. */
const SNAP = 8;

/**
 * One sheet of snow around the player: rows get wider apart with distance. x holds which column it is, and the shader
 * works out where that lies. -1..1 is the road, then the ice of a lake up to 2, then metres past the shore from 2 on.
 */
function sheet(ahead: number, rows: readonly (readonly [upTo: number, step: number])[]): BufferGeometry {
  const across: number[] = [];
  for (let i = COLUMNS.length - 1; i >= 0; i--) across.push(-2 - COLUMNS[i]!);
  for (let i = ICE_COLUMNS - 1; i > 0; i--) across.push(-1 - i / ICE_COLUMNS);
  for (let i = 0; i <= ROAD_COLUMNS; i++) across.push((i / ROAD_COLUMNS) * 2 - 1);
  for (let i = 1; i < ICE_COLUMNS; i++) across.push(1 + i / ICE_COLUMNS);
  for (const d of COLUMNS) across.push(2 + d);
  const along: number[] = [];
  for (let d = -24; d < ahead; d += rows.find(([upTo]) => d < upTo)![1]) along.push(d);
  const w = across.length;
  const position = new Float32Array(w * along.length * 3);
  along.forEach((d, j) => across.forEach((x, i) => position.set([x, 0, -d], (j * w + i) * 3)));
  const index = new Uint32Array((w - 1) * (along.length - 1) * 6);
  let o = 0;
  for (let j = 0; j < along.length - 1; j++) {
    for (let i = 0; i < w - 1; i++) {
      const a = j * w + i;
      index.set([a, a + 1, a + w, a + 1, a + w + 1, a + w], o);
      o += 6;
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(position, 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(position.length), 3));
  geometry.setIndex(new BufferAttribute(index, 1));
  return geometry;
}

const VERTEX_SHAPE = /* glsl */ `
float snowS = uSnowOrigin - (position.z + modelMatrix[3].z);
vec4 snowA = snowTable(snowS, 0.0);
vec4 snowB = snowTable(snowS, 1.0);
float snowSide = position.x < 0.0 ? -1.0 : 1.0;
float snowU = abs(position.x);
float snowX = snowU <= 1.0 ? snowU * snowA.x
  : snowU < 2.0 ? snowA.x + (snowU - 1.0) * snowA.y
  : min(snowA.x + snowA.y + snowU - 2.0, snowSide < 0.0 ? snowB.x : snowB.y);
snowX *= snowSide;
float snowY = snowHeight(snowS, snowX);
`;

const FRAGMENT_HEAD = /* glsl */ `
uniform sampler2D uLoose;
uniform sampler2D uPacked;
uniform sampler2D uTread;
/** Slope across and along the road, and how deep: x, y, depth 0..1. */
vec3 snowSlope;
float snowIce;
/** Share of the mirror image: only on the lake, because the mirror lies at its height. */
float snowMirror = 0.0;
float snowBlur = 0.0;

/** One wheel track centred at c: adds its slope, and returns 0..1 depth. */
float snowRut(vec2 p, float c, float half_, float depth, inout vec2 slope) {
  float u = (p.x - c) / half_;
  float g = exp(-u * u * u * u);
  slope.x += depth * 4.0 * u * u * u / half_ * g;
  // Snow pushed up on both sides.
  float e = (abs(u) - 1.45) / 0.3;
  float rim = exp(-e * e);
  slope.x -= 0.35 * depth * 2.0 * e / (0.3 * half_) * rim * sign(u);
  return g;
}
`;

const FRAGMENT_SURFACE = /* glsl */ `
vec2 snowP = vec2(vNsrStraight.x, uSnowOrigin - vNsrStraight.z);
float snowFar = length(vViewPosition);
vec4 snowA = snowTable(snowP.y, 0.0);
vec4 snowC = snowTable(snowP.y, 2.0);
float snowLake = snowC.x;
vec4 snowBig = texture2D(uSnowNoise, snowP / 22.0);
vec4 snowMid = texture2D(uSnowNoise, snowP / 5.3);
float snowEdge = abs(snowP.x) - snowA.x;
float snowRoad = 1.0 - smoothstep(-0.7, 0.25, snowEdge + (snowBig.g - 0.5) * 0.9);
// Trodden ground where the cars stop after the finish.
snowRoad = max(snowRoad, 0.85 * snowC.z * (1.0 - smoothstep(13.0, 17.0, snowEdge + (snowBig.g - 0.5) * 4.0)));
float snowOnIce = snowLake * (1.0 - smoothstep(-0.8, 0.6, snowEdge - snowA.y + (snowBig.g - 0.5) * 3.0));

// Far away the relief is finer than a pixel; it fades out instead of shimmering.
float snowNear = smoothstep(90.0, 12.0, snowFar);
vec3 loose = texture2D(uLoose, snowP / 4.0).rgb;
vec3 loose2 = texture2D(uLoose, snowP.yx / 13.0 + 0.37).rgb;
vec3 packed = texture2D(uPacked, snowP / 4.0).rgb;
vec3 packed2 = texture2D(uPacked, snowP / 11.0 + 0.21).rgb;
vec2 slopeLoose = (loose.xy - 0.5) * 1.5 + (loose2.yx - 0.5) * 1.1;
vec2 slopePacked = (packed.xy - 0.5) * 1.7 + (packed2.xy - 0.5) * 0.9;
vec2 slope = mix(slopeLoose, slopePacked, snowRoad) * mix(0.35, 1.0, snowNear);
float high = mix(loose.z, packed.z, snowRoad);

// Two lines of wheel tracks that wander across the road and cross each other.
float line1 = (textureLod(uSnowNoise, vec2(snowP.y / 420.0, 0.31), 0.0).r - 0.5) * snowA.x * 1.1;
float line2 = (textureLod(uSnowNoise, vec2(snowP.y / 300.0, 0.77), 0.0).g - 0.5) * snowA.x * 1.5;
float worn = 0.0;
float treadHere = 0.0;
vec2 treadUv = vec2(0.0);
vec2 rutSlope = vec2(0.0);
for (int i = 0; i < 4; i++) {
  float c = (i < 2 ? line1 : line2) + (i % 2 == 0 ? -0.78 : 0.78);
  float g = snowRut(snowP, c, i < 2 ? 0.27 : 0.2, i < 2 ? 0.06 : 0.03, rutSlope);
  float use = i < 2 ? 1.0 : 0.65;
  if (g * use > treadHere) {
    treadHere = g * use;
    treadUv = vec2((snowP.x - c) / 0.46 + 0.5, (snowP.y + float(i) * 0.17) / 0.64);
  }
  worn = max(worn, g * use);
}
float patchy = smoothstep(0.25, 0.6, snowMid.b * 0.6 + snowBig.a * 0.4);
worn *= snowRoad * mix(0.45, 1.0, patchy);
treadHere *= snowRoad;
rutSlope *= snowRoad;
// Fresh tracks of the cars, also through loose snow and across the lake.
vec2 fresh = nsrTracks(vNsrStraight.xz).rg;
if (fresh.x > 0.02) {
  vec2 e = vec2(0.04, 0.0);
  rutSlope.x -= (nsrTracks(vNsrStraight.xz + e).r - nsrTracks(vNsrStraight.xz - e).r) * mix(0.75, 0.4, snowRoad);
  if (fresh.x > treadHere) treadUv = vec2((fresh.y - 0.5) * 0.85 + 0.5, snowP.y / 0.64);
  treadHere = max(treadHere, fresh.x);
  worn = max(worn, fresh.x * mix(0.35, 0.8, snowRoad));
}
vec3 tread = texture2D(uTread, treadUv).rgb;
slope += rutSlope;
slope = mix(slope, slope * 0.35 + (tread.xy - 0.5) * 1.6 * snowNear, clamp(treadHere, 0.0, 1.0) * (1.0 - snowOnIce));

// Loose snow bright, driven snow greyer, tracks pressed down to dirty ice.
vec3 snowColor = mix(vec3(0.86, 0.885, 0.92), vec3(0.74, 0.77, 0.82), snowRoad * (0.55 + 0.45 * packed.z));
vec3 dirt = mix(vec3(0.17, 0.155, 0.14), vec3(0.31, 0.33, 0.37), snowMid.r);
snowColor = mix(snowColor, dirt, worn * mix(0.95, 0.62, tread.z) * (1.0 - snowLake));
snowColor *= mix(0.8, 1.04, high);
float snowRough = mix(0.92, 0.68, snowRoad);
snowRough = mix(snowRough, 0.5, worn);

// Polished ice, blue and smooth. The same field gives the grip.
snowIce = smoothstep(0.6, 0.72, texture2D(uSnowNoise, vec2(snowP.x / 34.0, snowP.y / 90.0)).a) * snowRoad * (1.0 - snowLake);
snowIce *= smoothstep(0.35, 0.62, snowMid.g + 0.25 * snowBig.b);
snowIce = max(snowIce, 0.0);
snowColor = mix(snowColor, vec3(0.20, 0.29, 0.38), snowIce * 0.8);
snowRough = mix(snowRough, 0.12, snowIce);
slope *= 1.0 - 0.85 * snowIce;

SNOW_LAKE

snowSlope = vec3(slope, high);
diffuseColor.rgb = snowColor;
`;

const FRAGMENT_LAKE = /* glsl */ `
if (snowOnIce > 0.0) {
  // Clear dark ice under blown drifts, with white cracks.
  float drift = texture2D(uSnowNoise, vec2(snowP.x / 38.0, snowP.y / 21.0)).b * 0.62 + snowMid.r * 0.24 + loose.z * 0.14;
  // Wind keeps the driven line and the middle clear and piles the snow up at the shore.
  drift -= 0.05 * snowRoad;
  drift += 0.16 * smoothstep(-22.0, 2.0, snowEdge - snowA.y);
  float dust = smoothstep(0.44, 0.62, drift) * 0.22;
  drift = smoothstep(0.555, 0.635, drift);
  vec2 warp = snowP + (snowBig.rg - 0.5) * 9.0;
  float crack = abs(texture2D(uSnowNoise, warp / 47.0).a - 0.5) * 47.0;
  crack = min(crack, abs(texture2D(uSnowNoise, warp.yx / 31.0 + 0.4).b - 0.5) * 36.0);
  float line = exp(-crack * crack * 90.0) * 0.55 + exp(-crack * 3.0) * 0.10;
  vec3 ice = mix(vec3(0.045, 0.085, 0.115), vec3(0.11, 0.17, 0.205), snowBig.r) + line * vec3(0.55, 0.62, 0.68);
  ice += 0.05 * smoothstep(0.55, 0.9, snowMid.a);
  float scratched = smoothstep(0.52, 0.9, packed.z) * 0.10 + worn * 0.12;
  ice += scratched + dust * vec3(0.5, 0.53, 0.58);
  // A second, blurred layer of cracks deeper in the ice, shifted by the angle you look from.
  vec3 into = nsrStraighten(normalize(vNsrWorld - cameraPosition));
  vec2 deep = warp + vec2(into.x, -into.z) / max(-into.y, 0.12) * 0.22;
  float below = min(abs(texture2D(uSnowNoise, deep / 47.0 + 0.13).a - 0.5) * 47.0, 4.0);
  ice += exp(-below * 5.0) * vec3(0.05, 0.09, 0.11) * snowNear;
  snowColor = mix(snowColor, mix(ice, vec3(0.80, 0.83, 0.88) * mix(0.85, 1.0, high), drift), snowOnIce);
  snowRough = mix(snowRough, mix(0.07 + scratched + dust * 0.8, 0.85, drift), snowOnIce);
  slope = mix(slope, mix(slope * 0.03 + (loose2.xy - 0.5) * 0.02, slopeLoose * 0.55, drift), snowOnIce);
  snowMirror = snowOnIce * (1.0 - drift) * (1.0 - dust);
  snowBlur = scratched + dust;
  snowIce = max(snowIce, snowMirror);
}
`;

const FRAGMENT_NORMAL = /* glsl */ `
{
  vec3 up = nsrStraighten(transpose(mat3(viewMatrix)) * normalize(vNormal));
  vec2 base = up.xz / max(up.y, 0.2);
  // The slope is measured along s, which runs against z.
  up = normalize(vec3(base.x - snowSlope.x, 1.0, base.y + snowSlope.y));
  normal = normalize(mat3(viewMatrix) * nsrAlongRoad(up));
}
`;

/** Shows the mirror image in smooth ice. */
const FRAGMENT_MIRROR = /* glsl */ `
if (uReflectionStrength > 0.0 && snowMirror > 0.01) {
  vec3 view = normalize(cameraPosition - vNsrWorld);
  vec4 at = uReflectionMatrix * vec4(vNsrWorld, 1.0);
  vec2 uv = at.xy / at.w + snowSlope.xy * vec2(0.35, 0.7) * 0.25;
  float far_ = clamp(snowFar / 60.0, 0.0, 1.0);
  // Ice is never quite flat: what it shows is drawn out towards the viewer.
  float lod = mix(1.0, 2.0, far_) + 5.0 * snowBlur;
  vec2 drawn = vec2(0.0, 0.004 + 0.012 * snowBlur);
  vec3 seen = 0.4 * textureLod(uReflectionMap, uv, lod).rgb + 0.3 * (textureLod(uReflectionMap, uv + drawn, lod).rgb + textureLod(uReflectionMap, uv - drawn, lod).rgb);
  float facing = clamp(dot(view, nsrAlongRoad(normalize(vec3(-snowSlope.x, 1.0, snowSlope.y)))), 0.0, 1.0);
  float fresnel = 0.05 + 0.95 * pow(1.0 - facing, 3.2);
  outgoingLight -= reflectedLight.indirectSpecular * snowMirror * uReflectionStrength;
  outgoingLight = mix(outgoingLight, seen, fresnel * snowMirror * uReflectionStrength);
}
`;

export function createGround(ctx: GameContext, field: SnowField, sun: SunUniforms, textures: GroundTextures) {
  const uniforms = {
    ...field.uniforms,
    ...sun,
    uLoose: { value: textures.loose },
    uPacked: { value: textures.packed },
    uTread: { value: textures.tread },
  };
  const shape: SurfaceExtension['patch'] = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    // The depth shader mentions the normal as well, but leaves it out.
    const lit = shader.vertexShader.includes('#include <normal_vertex>');
    shader.vertexShader = FIELD_GLSL + shader.vertexShader
      .replace('#include <beginnormal_vertex>', /* glsl */ `${VERTEX_SHAPE}
        vec2 snowE = vec2(0.3, 0.0);
        vec3 objectNormal = normalize(vec3(
          snowHeight(snowS, snowX - snowE.x) - snowHeight(snowS, snowX + snowE.x),
          2.0 * snowE.x,
          snowHeight(snowS + snowE.x, snowX) - snowHeight(snowS - snowE.x, snowX)));`)
      .replace('#include <begin_vertex>', `${lit ? '' : VERTEX_SHAPE}
        // The sheet for the shadow is coarser. A little lower, it cannot poke out of the snow and shade it in stripes.
        vec3 transformed = vec3(snowX, snowY${lit ? '' : ' - 0.12'}, position.z);`);
  };
  const look: SurfaceExtension = {
    key: 'snow-ground',
    patch(shader) {
      shape(shader);
      shader.fragmentShader = FIELD_GLSL + SNOW_LIGHT_GLSL.head + softenCarLight(shader.fragmentShader, 'mix(mix(0.045, 0.09, uCarNight), 0.4, snowIce)')
        .replace('void main() {', `${FRAGMENT_HEAD}\nvoid main() {`)
        .replace('#include <map_fragment>', FRAGMENT_SURFACE.replace('SNOW_LAKE', FRAGMENT_LAKE))
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = snowRough;')
        .replace('#include <normal_fragment_maps>', FRAGMENT_NORMAL)
        .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nsnowGlow = (1.0 - snowIce) * mix(1.0, 0.45, worn);\nsnowSparkle = (1.0 - snowIce) * (1.0 - 0.7 * worn);')
        .replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>\n${SNOW_LIGHT_GLSL.direct}`)
        .replace('#include <opaque_fragment>', `${FRAGMENT_MIRROR}\n#include <opaque_fragment>`);
    },
  };
  const material = ctx.surfaces.standard({ roughness: 1 }, 'surface', look, 'road');
  const mesh = new Mesh(sheet(ctx.quality.drawDistance + 60, [[40, 0.5], [112, 1], [240, 2], [400, 4], [Infinity, 8]]), material);
  mesh.name = 'snow-ground';
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  mesh.layers.set(LAYER.GROUND);
  // Only the banks near the road throw a shadow worth drawing, and a coarser sheet does for that.
  const shade = new Mesh(sheet(88, [[40, 1], [Infinity, 2]]), material);
  shade.name = 'snow-ground-shadow';
  shade.frustumCulled = false;
  shade.castShadow = true;
  shade.customDepthMaterial = ctx.surfaces.depth({ key: 'snow-ground', patch: shape }, 'road');
  shade.layers.set(LAYER.SHADOW_ONLY);
  ctx.scene.add(mesh, shade);
  return (playerS: number) => {
    field.uniforms.uSnowOrigin.value = ctx.space.originS;
    mesh.position.z = shade.position.z = ctx.space.toZ(Math.floor(playerS / SNAP) * SNAP);
  };
}
