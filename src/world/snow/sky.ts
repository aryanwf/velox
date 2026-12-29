import {
  BackSide,
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  DataUtils,
  EquirectangularReflectionMapping,
  HalfFloatType,
  RGBAFormat,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  RepeatWrapping,
  ShaderMaterial,
  SphereGeometry,
  TextureLoader,
  Vector3,
  Color,
  type IUniform,
  type Texture,
} from 'three';
import type { Rng } from '../../core/rng';
import { LAYER } from '../../core/stages';
import type { GameContext } from '../../core/types';
import skyUrl from './assets/sky.webp';
import { byColumn, drawArcInView } from './ringView';

/** Turn of the sun in the picture from its centre, as a share of a full circle. From scripts/snow/pack-sky.py. */
const SUN_IN_PICTURE = 50 / 360;

export async function loadSky(): Promise<Texture> {
  const texture = await new TextureLoader().loadAsync(skyUrl);
  texture.wrapS = RepeatWrapping;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.magFilter = LinearFilter;
  return texture;
}

/** Colour that snow all around throws back up. */
const FROM_BELOW = [0.2, 0.235, 0.31] as const;

/** Light from a closed cover of cloud: grey, from everywhere. */
const OVERCAST = [0.52, 0.56, 0.62] as const;

/** The sky as light for every material: a small panorama with the sun straight ahead (-Z). `cloud` 0..1 covers it. */
export function skyLight(picture: Texture, cloud = 0): Texture {
  const w = 256;
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h / 2;
  const draw = canvas.getContext('2d', { willReadFrequently: true })!;
  draw.drawImage(picture.image as CanvasImageSource, 0, 0, w, h / 2);
  const pixels = draw.getImageData(0, 0, w, h / 2).data;
  const data = new Uint16Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      // Column 0 looks along -X, a quarter turn to the left of the sun.
      const turn = (x + 0.5) / w - 0.25;
      const column = Math.floor((turn + 0.5 + SUN_IN_PICTURE + 1) * w) % w;
      for (let c = 0; c < 3; c++) {
        let value: number = FROM_BELOW[c]!;
        if (y >= h / 2) {
          const v = (pixels[((h - 1 - y) * w + column) * 4 + c]! / 255) ** 2;
          value = v / Math.max(1.004 - v, 0.004);
          value += (OVERCAST[c]! - value) * cloud;
        }
        data[(y * w + x) * 4 + c] = DataUtils.toHalfFloat(value);
      }
      data[(y * w + x) * 4 + 3] = DataUtils.toHalfFloat(1);
    }
  }
  const light = new DataTexture(data, w, h, RGBAFormat, HalfFloatType);
  light.mapping = EquirectangularReflectionMapping;
  light.magFilter = light.minFilter = LinearFilter;
  light.needsUpdate = true;
  return light;
}

export interface SkyUniforms {
  /** Compass direction of the player's forward, radians, + is to the right. */
  readonly uHeading: IUniform<number>;
  readonly uSun: IUniform<Vector3>;
  readonly uSunLight: IUniform<Color>;
  readonly uAir: IUniform<Color>;
  readonly uAirSun: IUniform<Color>;
  /** Light from the whole sky, on the mountains. */
  readonly uSkyLight: IUniform<Color>;
  /** 0 evening .. 1 night with stars and a moon in place of the sun. */
  readonly uDark: IUniform<number>;
  /** 1 when cloud covers all of it. */
  readonly uCloud: IUniform<number>;
}

const SKY_GLSL = /* glsl */ `
uniform sampler2D uSky;
uniform vec3 uSun;
uniform vec3 uAir;
uniform vec3 uAirSun;

/** The sky picture in a direction, turned so that its sun stands where the light comes from. */
vec3 skyColor(vec3 d, float sunTurn) {
  float turn = atan(d.x, -d.z) / 6.2831853;
  vec2 uv = vec2(fract(turn - sunTurn + 0.5 + ${SUN_IN_PICTURE.toFixed(5)}), clamp(asin(clamp(d.y, 0.0, 1.0)) / 1.5707963, 0.003, 0.997));
  // Stepping over the seam must not pick the smallest mipmap.
  vec3 c = textureLod(uSky, uv, 0.0).rgb;
  c *= c;
  return c / max(1.004 - c, 0.004);
}

vec3 airColor(vec3 d) {
  float towards = max(dot(normalize(vec3(d.x, 0.0, d.z)), normalize(vec3(uSun.x, 0.0, uSun.z))), 0.0);
  return mix(uAir, uAirSun, pow(towards, 3.0));
}
`;

const DOME_VERTEX = /* glsl */ `
varying vec3 vDirection;
void main() {
  vDirection = position;
  gl_Position = (projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0)).xyww;
}
`;

const DOME_FRAGMENT = /* glsl */ `
${SKY_GLSL}
uniform vec3 uSunLight;
uniform float uDark;
uniform float uCloud;
varying vec3 vDirection;

/** Stars stay with the sky as the road turns, so they are measured from the moon. */
float stars(vec3 d, float turn) {
  vec2 at = vec2((atan(d.x, -d.z) / 6.2831853 - turn) * 420.0, asin(clamp(d.y, 0.0, 1.0)) * 90.0);
  vec2 id = floor(at);
  vec3 p = fract(vec3(id.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yzx + 33.33);
  float pick = fract((p.x + p.y) * p.z);
  vec2 off = fract(at) - 0.5 - 0.6 * (vec2(fract(pick * 71.3), fract(pick * 31.7)) - 0.5);
  float size = fract(pick * 913.0);
  return step(0.72, pick) * exp(-dot(off, off) * mix(1500.0, 420.0, size * size)) * mix(0.15, 1.0, size * size);
}

void main() {
  vec3 d = normalize(vDirection);
  float sunTurn = atan(uSun.x, -uSun.z) / 6.2831853;
  vec3 c = skyColor(d, sunTurn) * vec3(1.02, 0.97, 1.0);
  // The picture is very bright around its sun; the clouds there should still show.
  float bright = max(c.r, max(c.g, c.b));
  float held = bright < 0.45 ? bright : 0.45 + 0.75 * (1.0 - exp((0.45 - bright) / 1.1));
  c *= held / max(bright, 0.001) * vec3(0.94, 0.98, 1.08);
  // Thin evening cloud: teal between, pale copper where it is thick.
  float veil = smoothstep(0.32, 0.95, held + 0.10 * d.y);
  c = mix(c, mix(vec3(0.21, 0.41, 0.52), vec3(1.0, 0.80, 0.65), veil) * (0.62 + 0.42 * held), 0.85);
  if (uDark > 0.0) {
    // The same clouds, lit by the moon, with stars in the gaps.
    float cloud = smoothstep(0.25, 0.9, held);
    vec3 night = vec3(0.0055, 0.0080, 0.0150) + vec3(0.020, 0.026, 0.038) * cloud;
    night += vec3(0.85, 0.92, 1.0) * 1.6 * stars(d, sunTurn) * (1.0 - cloud) * smoothstep(0.03, 0.25, d.y);
    c = mix(c, night, uDark);
  }
  // Grey, a little darker overhead, with the faint pattern of the clouds behind it.
  c = mix(c, uAir * mix(1.08, 0.78, smoothstep(0.05, 0.9, d.y)) * (0.93 + 0.14 * held), uCloud);
  c = mix(airColor(d), c, smoothstep(-0.01, 0.12, d.y));
  float near_ = max(dot(d, uSun), 0.0);
  // The moon is a disc with an edge, the sun only a glare.
  c += uDark * vec3(1.9, 2.0, 2.1) * smoothstep(0.99985, 0.99991, near_);
  c += (1.0 - 0.85 * uCloud) * uSunLight * (0.9 * (1.0 - uDark) * (1.0 - uCloud) * pow(near_, 2600.0) + 0.03 * pow(near_, 160.0) + 0.003 * pow(near_, 14.0));
  gl_FragColor = vec4(c, 1.0);
}
`;

/* ---------- Mountains ---------- */

const AROUND = 960;
const RINGS = 36;
/** How far below the camera the foot of the ring stands, as the vertex shader has it. */
const BELOW = 0.1;

/** Ridged noise around a circle and outwards, so that it closes. */
function ridges(rng: Rng): (turn: number, out: number) => number {
  const size = 64;
  const grids = Array.from({ length: 6 }, () => Float32Array.from({ length: size * size }, () => rng.next()));
  const value = (grid: Float32Array, u: number, v: number, period: number) => {
    const i = Math.floor(u);
    const j = Math.floor(v);
    const a = u - i;
    const b = v - j;
    const s = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
    const at = (p: number, q: number) => grid[(((q % size) + size) % size) * size + (((p % period) + period) % period) % size]!;
    const x0 = at(i, j) + (at(i + 1, j) - at(i, j)) * s(a);
    const x1 = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * s(a);
    return x0 + (x1 - x0) * s(b);
  };
  return (turn, out) => {
    let sum = 0;
    let weight = 0.5;
    let sharp = 1;
    let period = 16;
    for (const grid of grids) {
      const n = 1 - Math.abs(value(grid, turn * period + 0.35 * Math.sin(out * 5), (out * period) / 7, period) * 2 - 1);
      sum += weight * n * n * sharp;
      sharp = Math.min(1, 0.3 + n * n * 1.2);
      weight *= 0.5;
      period *= 2;
    }
    return sum;
  };
}

/** A ring of peaks around the player, drawn at the distance of the sky: inner foothills first, summits behind. */
export function mountainRing(rng: Rng): BufferGeometry {
  const height = ridges(rng.fork('ridges'));
  const tall = ridges(rng.fork('massifs'));
  const position = new Float32Array(AROUND * RINGS * 3);
  const at = (i: number, j: number) => (j * AROUND + ((i + AROUND) % AROUND)) * 3;
  for (let j = 0; j < RINGS; j++) {
    const out = j / (RINGS - 1);
    const radius = 3 + out * 4.2;
    // Foothills low, a steep face, and the back hidden behind the ridge.
    const envelope = 0.10 * Math.min(1, out * 5) + 0.95 * Math.exp(-(((out - 0.66) / 0.23) ** 2));
    for (let i = 0; i < AROUND; i++) {
      const turn = i / AROUND;
      const massif = 0.45 + 0.9 * tall(turn, 0.3);
      const peak = envelope * massif * (0.35 + 1.05 * height(turn, out * 1.6)) * 1.35;
      // Table mountains: the ice has planed their tops off, each at a height of its own.
      const top = 0.34 + 0.34 * tall(turn, 0.9);
      const y = peak < top ? peak : top + (peak - top) * 0.1;
      const angle = turn * Math.PI * 2;
      position.set([Math.sin(angle) * radius, y, -Math.cos(angle) * radius], at(i, j));
    }
  }
  const index: number[] = [];
  // Far rings first: there is no depth between them, so the near ones have to be drawn over.
  for (let j = RINGS - 2; j >= 0; j--) {
    for (let i = 0; i < AROUND; i++) {
      const a = at(i, j) / 3;
      const b = at(i + 1, j) / 3;
      const c = at(i, j + 1) / 3;
      const d = at(i + 1, j + 1) / 3;
      index.push(a, b, c, b, d, c);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(position, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  // Only now, so that the normals are summed in the order of the rings.
  byColumn(geometry, AROUND);
  return geometry;
}

const MOUNTAIN_VERTEX = /* glsl */ `
uniform float uHeading;
varying vec3 vPlace;
varying vec3 vUp;
varying vec3 vMap;
void main() {
  // The compass turns against the player.
  float s = sin(uHeading);
  float c = cos(uHeading);
  mat3 turn = mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c);
  vMap = position;
  vPlace = turn * position;
  vUp = turn * normal;
  gl_Position = (projectionMatrix * vec4(mat3(viewMatrix) * (vPlace - vec3(0.0, ${BELOW.toFixed(2)}, 0.0)), 1.0)).xyww;
}
`;

const MOUNTAIN_FRAGMENT = /* glsl */ `
${SKY_GLSL}
uniform vec3 uSunLight;
uniform sampler2D uSnowNoise;
uniform vec3 uSkyLight;
uniform float uCloud;
varying vec3 vPlace;
varying vec3 vUp;
varying vec3 vMap;
void main() {
  float turn = atan(vMap.x, -vMap.z);
  // Close to square on the face, whatever the ring.
  vec2 face = vec2(turn * 5.0, vMap.y * 1.1 + length(vMap.xz) * 0.35);
  vec4 n1 = texture2D(uSnowNoise, face * 0.23);
  vec4 n2 = texture2D(uSnowNoise, vec2(face.x * 1.7, face.y * 0.35));
  vec4 n3 = texture2D(uSnowNoise, face * 1.3) * 0.45 + texture2D(uSnowNoise, face * 4.1 + 0.3) * 0.32 + texture2D(uSnowNoise, face * 11.0 + 0.7) * 0.23;
  vec3 up = normalize(vUp);
  vec3 side = normalize(vec3(-vPlace.z, 0.0, vPlace.x));
  // Gullies run down the face.
  up = normalize(up + side * (n2.r - 0.5) * 0.7 + vec3(0.0, (n3.g - 0.5) * 0.9, 0.0) + side * (n3.r - 0.5) * 1.3);
  up.y = max(up.y, 0.12);
  float steep = 1.0 - up.y;
  float snow = smoothstep(0.62, 0.36, steep + (n1.g - 0.5) * 0.35 + (n3.b - 0.5) * 0.22);
  vec3 rock = mix(vec3(0.10, 0.092, 0.092), vec3(0.20, 0.178, 0.168), n3.a);
  vec3 color = mix(rock, vec3(0.84, 0.86, 0.90), snow);
  float lit = max(dot(up, uSun), 0.0);
  // Low light skims the summits: the feet are already in the shade of the valley.
  float reach = smoothstep(0.05, 0.42, vMap.y);
  float glow = pow(clamp(dot(up, uSun) * 0.5 + 0.5, 0.0, 1.0), 2.0) * snow * 0.22;
  vec3 light = uSunLight * (lit + glow) * reach * 0.3183 + uSkyLight * (0.55 + 0.45 * up.y);
  color *= light;
  // A dark band of forest at the foot.
  float trees = smoothstep(0.34, 0.12, vMap.y + (n1.r - 0.5) * 0.22 + (n3.r - 0.5) * 0.06) * smoothstep(0.75, 0.4, steep);
  color = mix(color, vec3(0.13, 0.15, 0.12) * uSkyLight + 0.05 * n3.g * light, trees * 0.8);
  vec3 d = normalize(vPlace);
  float air = mix(0.88, 0.30, smoothstep(0.02, 0.62, vMap.y)) * mix(0.8, 1.05, smoothstep(3.0, 6.5, length(vMap.xz)));
  gl_FragColor = vec4(mix(color, airColor(d), clamp(air + 0.6 * uCloud, 0.0, 0.97)), 1.0);
}
`;

export function createSky(ctx: GameContext, texture: Texture, noise: IUniform<Texture>) {
  const uniforms: SkyUniforms & { uSky: IUniform<Texture>; uSnowNoise: IUniform<Texture> } = {
    uSky: { value: texture },
    uSnowNoise: noise,
    uHeading: { value: 0 },
    uSun: { value: new Vector3(0, 0.15, -1) },
    uSunLight: { value: new Color() },
    uAir: { value: new Color() },
    uAirSun: { value: new Color() },
    uSkyLight: { value: new Color() },
    uDark: { value: 0 },
    uCloud: { value: 0 },
  };
  const sky = new Mesh(
    new SphereGeometry(1, 48, 32),
    new ShaderMaterial({ side: BackSide, depthWrite: false, uniforms: { ...uniforms }, vertexShader: DOME_VERTEX, fragmentShader: DOME_FRAGMENT }),
  );
  const mountains = new Mesh(
    mountainRing(ctx.rng.fork('mountains')),
    new ShaderMaterial({ side: BackSide, depthWrite: false, uniforms: { ...uniforms }, vertexShader: MOUNTAIN_VERTEX, fragmentShader: MOUNTAIN_FRAGMENT }),
  );
  drawArcInView(mountains, uniforms.uHeading, BELOW);
  sky.name = 'snow-sky';
  mountains.name = 'mountains';
  sky.renderOrder = 1000;
  mountains.renderOrder = 1001;
  for (const mesh of [sky, mountains]) {
    mesh.frustumCulled = false;
    mesh.layers.set(LAYER.SHARED);
    ctx.scene.add(mesh);
  }
  return { uniforms, dome: sky };
}
