import {
  BufferGeometry,
  Color,
  DoubleSide,
  FrontSide,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Mesh,
  PlaneGeometry,
  RepeatWrapping,
  SRGBColorSpace,
  TextureLoader,
  Vector4,
  type Material,
  type Texture,
} from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { LAYER } from '../../core/stages';
import type { GameContext, SurfaceExtension } from '../../core/types';
import { ALPHA_CUT, IMPOSTORS, SNOW_MODELS, SNOW_TEXTURES, TREES, type TreeName } from './assets';
import type { SnowField } from './field';
import { SNOW_LIGHT_GLSL, type SunUniforms } from './light';

export interface SnowModels {
  readonly nodes: ReadonlyMap<string, BufferGeometry>;
  readonly textures: Readonly<Record<keyof typeof SNOW_TEXTURES, Texture>>;
}

export async function loadModels(): Promise<SnowModels> {
  const models = new GLTFLoader();
  const images = new TextureLoader();
  const nodes = new Map<string, BufferGeometry>();
  const textures = {} as Record<keyof typeof SNOW_TEXTURES, Texture>;
  await Promise.all([
    ...Object.values(SNOW_MODELS).map(async (url) => {
      const { scene } = await models.loadAsync(url);
      scene.traverse((object) => {
        if ((object as Mesh).isMesh) nodes.set(object.name, (object as Mesh).geometry);
      });
    }),
    ...(Object.keys(SNOW_TEXTURES) as (keyof typeof SNOW_TEXTURES)[]).map(async (name) => {
      const texture = await images.loadAsync(SNOW_TEXTURES[name]);
      texture.flipY = false;
      texture.anisotropy = 4;
      if (name.startsWith('branches')) texture.wrapT = RepeatWrapping;
      if (name.endsWith('Albedo')) texture.colorSpace = SRGBColorSpace;
      textures[name] = texture;
    }),
  ]);
  return { nodes, textures };
}

/** One thing standing beside the road, for the whole route. */
export interface Placed {
  readonly s: number;
  readonly x: number;
  readonly y: number;
  readonly yaw: number;
  readonly scale: number;
  readonly tint: Color;
}

const AT = new Matrix4();

/** An instanced mesh that is filled again whenever the player has moved on a little. */
export class Batch {
  readonly mesh: InstancedMesh;
  private filled = 0;

  constructor(ctx: GameContext, geometry: BufferGeometry, material: Material, max: number, layer: number, depth?: Mesh['customDepthMaterial']) {
    this.mesh = new InstancedMesh(geometry, material, max);
    this.mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(max * 3).fill(1), 3);
    this.mesh.frustumCulled = false;
    this.mesh.layers.set(layer);
    this.mesh.receiveShadow = layer !== LAYER.SHADOW_ONLY;
    this.mesh.castShadow = layer === LAYER.SHADOW_ONLY;
    if (depth) this.mesh.customDepthMaterial = depth;
    ctx.scene.add(this.mesh);
  }

  begin(): void {
    this.filled = 0;
  }

  add(item: Placed, z: number, turn = true): number {
    const i = this.filled;
    if (i >= this.mesh.instanceMatrix.count) return -1;
    this.filled++;
    const c = (turn ? Math.cos(item.yaw) : 1) * item.scale;
    const n = (turn ? Math.sin(item.yaw) : 0) * item.scale;
    AT.set(c, 0, n, item.x, 0, item.scale, 0, item.y, -n, 0, c, z, 0, 0, 0, 1);
    AT.toArray(this.mesh.instanceMatrix.array, i * 16);
    item.tint.toArray(this.mesh.instanceColor!.array, i * 3);
    return i;
  }

  commit(): void {
    this.mesh.count = this.filled;
    this.mesh.visible = this.filled > 0;
    for (const a of [this.mesh.instanceMatrix, this.mesh.instanceColor!]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.filled * a.itemSize);
      a.needsUpdate = true;
    }
  }
}

interface Tree extends Placed {
  readonly type: TreeName;
}

const TREE_NAMES = Object.keys(TREES) as TreeName[];
/** Share of each kind in the thick of the forest. */
const MIX: Readonly<Record<string, number>> = { spruce_tall: 0.27, spruce_mid: 0.29, spruce_slim: 0.22, fir_wide: 0.12, young: 0.08, snag: 0.02 };
/** Metres at which a tree drops to the next level. The last one is the impostor. */
/** Off until the pictures of whole trees are made; the simplest model stands in up to FAR metres. */
const IMPOSTORS_READY = false;
const FAR = 340;

const LEVELS = { low: [0, 26, 90], medium: [18, 45, 120], high: [30, 72, 160], ultra: [45, 110, 230] } as const;
/** Trees further than this throw no shadow that anyone could see. */
const SHADOW_REACH = 230;

function planTrees(ctx: GameContext, field: SnowField): Tree[] {
  const rng = ctx.rng.fork('forest');
  const { track, quality } = ctx;
  const trees: Tree[] = [];
  const cell = 5.2;
  const names = Object.entries(MIX).filter(([name]) => name in TREES) as [TreeName, number][];
  for (let s = -120; s < track.length + 700; s += cell) {
    const p = field.profile(s);
    const at = Math.min(track.length - 1, Math.max(0, s));
    const curve = track.curvature(at);
    for (const side of [-1, 1] as const) {
      const room = p.room[side < 0 ? 0 : 1];
      for (let d = 0; d < 135; d += cell * (d < 45 ? 1 : 1.35)) {
        // The numbers are drawn before anything is decided, so every quality preset has the same forest.
        const [a, b, keep, kind, size, yaw, shade] = [rng.next(), rng.next(), rng.next(), rng.next(), rng.next(), rng.next(), rng.next()] as const;
        const out = p.half + p.shore + track.runoff + 0.8 + d + a * cell;
        const x = side * out;
        const here = s + b * cell;
        if (out > room - 2 || x * curve > 0.8) continue;
        const thick = field.forest(here, x);
        // Open at the edge in places, closed further in.
        const chance = Math.min(1, thick * (d < 8 ? 0.62 : 0.86)) * (d > 45 ? 0.75 : 1);
        if (keep > chance || (d > 60 && keep > quality.propDensity * chance)) continue;
        let left = kind * names.reduce((sum, [, w]) => sum + w, 0);
        let type = names[0]![0];
        for (const [name, weight] of names) {
          type = name;
          if ((left -= weight) <= 0) break;
        }
        if (d < 10 && shade < 0.22 && 'young' in TREES) type = 'young' as TreeName;
        const tone = 0.82 + 0.3 * shade;
        trees.push({
          type, s: here, x, y: field.height(here, x) - 0.15, yaw: yaw * Math.PI * 2, scale: 0.78 + 0.5 * size * size + (d > 30 ? 0.1 : 0),
          tint: new Color(tone * (0.96 + 0.08 * a), tone, tone * (0.97 + 0.06 * b)),
        });
      }
    }
  }
  return trees.sort((a, b) => a.s - b.s);
}

const WIND_VERTEX = /* glsl */ `
attribute vec4 color;
uniform float uTime;
varying vec2 vCrown;
`;

const WIND_MOVE = /* glsl */ `
vCrown = color.ra;
#ifdef USE_INSTANCING
  vec2 windAt = instanceMatrix[3].xz;
#else
  vec2 windAt = vec2(0.0);
#endif
float gust = 0.6 + 0.4 * sin(uTime * 0.31 + windAt.x * 0.02);
float sway = sin(uTime * 0.9 + windAt.x * 0.13 + windAt.y * 0.07) + 0.5 * sin(uTime * 2.1 + windAt.y * 0.2);
transformed.x += color.g * color.g * sway * 0.10 * gust;
transformed.y += color.a * sin(uTime * (2.2 + 1.7 * color.b) + color.b * 40.0) * 0.045 * gust * color.g;
`;

/** Needles let the low sun through; the snow on them glows. */
const FOLIAGE_DIRECT = /* glsl */ `
float treeOpen = 0.8;
void RE_Direct_Tree(const in IncidentLight light, const in vec3 at, const in vec3 n, const in vec3 v, const in vec3 cn,
    const in PhysicalMaterial m, inout ReflectedLight sum) {
  RE_Direct_Physical(light, at, n, v, cn, m, sum);
  float back = clamp(-dot(n, light.direction) * 0.6 + 0.4, 0.0, 1.0);
  float through = 0.35 + 1.3 * pow(clamp(dot(-v, light.direction), 0.0, 1.0), 5.0);
  sum.directDiffuse += light.color * m.diffuseColor * uGlowColor * back * through * 0.14 * treeOpen;
}
#undef RE_Direct
#define RE_Direct RE_Direct_Tree
`;

/** Normals of the crown point outwards on both sides of a frond, so they are never flipped. */
const NORMAL_BOTH = /* glsl */ `
float faceDirection = 1.0;
vec3 normal = normalize(vNormal);
#ifdef USE_NORMALMAP_TANGENTSPACE
  mat3 tbn = getTangentFrame(-vViewPosition, normal, vNormalMapUv);
#endif
vec3 nonPerturbedNormal = normal;
`;

function treeMaterials(ctx: GameContext, sun: SunUniforms, { textures }: SnowModels) {
  const wind = (vertex: string) =>
    WIND_VERTEX + vertex.replace('#include <begin_vertex>', `#include <begin_vertex>\n${WIND_MOVE}`);
  const extension: SurfaceExtension = {
    key: 'snow-tree',
    patch(shader) {
      Object.assign(shader.uniforms, sun, { uPackedMap: { value: textures.branchesPacked } });
      shader.vertexShader = wind(shader.vertexShader);
      shader.fragmentShader = SNOW_LIGHT_GLSL.head + shader.fragmentShader
        .replace('void main() {', 'uniform sampler2D uPackedMap;\nvarying vec2 vCrown;\nvoid main() {')
        .replace('#include <map_fragment>', /* glsl */ `#include <map_fragment>
          vec3 treePacked = texture2D(uPackedMap, vMapUv).rgb;
          // Smaller mipmaps lose their needles; this keeps the crown as full as it was.
          vec2 treePx = vec2(length(dFdx(vMapUv)), length(dFdy(vMapUv))) * 2048.0;
          diffuseColor.a = clamp(diffuseColor.a * (1.0 + 0.22 * max(0.0, log2(max(treePx.x, treePx.y)))), 0.0, 1.0);
          treeOpen = treePacked.r * mix(0.25, 1.0, vCrown.x);
          diffuseColor.rgb = mix(diffuseColor.rgb * 0.8, diffuseColor.rgb, treePacked.b) * mix(0.35, 1.0, vCrown.x) * mix(0.6, 1.0, treePacked.r);`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = max(0.55, treePacked.g);')
        .replace('#include <normal_fragment_begin>', NORMAL_BOTH)
        .replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>\n${FOLIAGE_DIRECT}`)
        .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.indirectDiffuse *= treeOpen;\nreflectedLight.indirectSpecular *= treeOpen * 0.4;');
    },
  };
  const shared = { map: textures.branchesAlbedo, alphaTest: ALPHA_CUT, side: DoubleSide } as const;
  const material = ctx.surfaces.standard(
    { ...shared, normalMap: textures.branchesNormal, alphaToCoverage: ctx.quality.msaa > 0 },
    'none', extension, 'rigid',
  );
  const depth = ctx.surfaces.depth(
    { key: 'snow-tree', patch: (shader) => void (Object.assign(shader.uniforms, ctx.uniforms), (shader.vertexShader = wind(shader.vertexShader))) },
    'rigid', shared,
  );
  return { material, depth };
}

/** A flat picture of a whole tree that faces the camera, from the nearest of eight sides. */
function impostorMaterial(ctx: GameContext, sun: SunUniforms, { textures }: SnowModels) {
  const cells = TREE_NAMES.map((name) => {
    const [u0, v0, u1, v1] = IMPOSTORS[name].cells[0]!;
    return new Vector4(u0, v0, u1 - u0, v1 - v0);
  });
  const sizes = TREE_NAMES.map((name) => new Vector4(IMPOSTORS[name].width, IMPOSTORS[name].height, IMPOSTORS[name].base, 0));
  const count = TREE_NAMES.length;
  return ctx.surfaces.standard(
    { map: textures.impostorsAlbedo, alphaTest: ALPHA_CUT, side: FrontSide, alphaToCoverage: ctx.quality.msaa > 0 },
    'none',
    {
      key: 'snow-impostor',
      patch(shader) {
        Object.assign(shader.uniforms, sun, { uCells: { value: cells }, uSizes: { value: sizes }, uNormals: { value: textures.impostorsNormal } });
        shader.vertexShader = /* glsl */ `
          attribute vec2 kind;
          uniform vec4 uCells[${count}];
          uniform vec4 uSizes[${count}];
          varying vec2 vSpin;
        ` + shader.vertexShader
          .replace('#include <uv_vertex>', '#include <uv_vertex>\nvec3 boardRight;')
          .replace('#include <begin_vertex>', /* glsl */ `
            int boardKind = int(kind.x + 0.5);
            NsrRoad boardAt = nsrRoad(instanceMatrix[3].z);
            float boardX = nsrOffset(instanceMatrix[3].x, boardAt.curvature);
            vec2 boardPlace = boardAt.at + boardX * vec2(boardAt.turn.y, boardAt.turn.x);
            vec2 toEye = normalize(cameraPosition.xz - boardPlace);
            // Undo the turn of the road, which is added again below.
            toEye = vec2(toEye.x * boardAt.turn.y + toEye.y * boardAt.turn.x, toEye.y * boardAt.turn.y - toEye.x * boardAt.turn.x);
            vec4 size = uSizes[boardKind];
            vec3 transformed = vec3(toEye.y * position.x * size.x, size.z + (position.y + 0.5) * size.y, -toEye.x * position.x * size.x);
            float side = mod(floor((atan(toEye.x, toEye.y) - kind.y) / 0.78539816 + 0.5), 8.0);
            vec4 cell = uCells[boardKind];
            vMapUv = vec2(cell.x + (side + position.x + 0.5) * cell.z, cell.y + (0.5 - position.y) * cell.w);
            vSpin = vec2(sin(kind.y), cos(kind.y));`);
        shader.fragmentShader = SNOW_LIGHT_GLSL.head + shader.fragmentShader
          .replace('void main() {', 'uniform sampler2D uNormals;\nvarying vec2 vSpin;\nvoid main() {')
          .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.a = clamp(diffuseColor.a * 1.25, 0.0, 1.0);')
          .replace('#include <normal_fragment_begin>', /* glsl */ `
            float faceDirection = 1.0;
            vec3 board = texture2D(uNormals, vMapUv).xyz * 2.0 - 1.0;
            board = vec3(board.x * vSpin.y + board.z * vSpin.x, board.y, board.z * vSpin.y - board.x * vSpin.x);
            vec3 normal = normalize(mat3(viewMatrix) * nsrAlongRoad(board));
            vec3 nonPerturbedNormal = normal;`)
          .replace('#include <normal_fragment_maps>', '')
          .replace('#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>\n${FOLIAGE_DIRECT}`)
          .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.indirectSpecular *= 0.3;');
      },
    },
    'rigid',
  );
}

/** Fills everything again after this many metres. */
const REFILL = 6;

export function createForest(ctx: GameContext, field: SnowField, sun: SunUniforms, models: SnowModels): (playerS: number) => void {
  const trees = planTrees(ctx, field);
  const { material, depth } = treeMaterials(ctx, sun, models);
  const levels = LEVELS[ctx.quality.name];
  const reach = ctx.quality.drawDistance + 40;
  const geometry = (name: TreeName, lod: number) => {
    const { lods } = TREES[name];
    return models.nodes.get(lods[Math.min(lod, lods.length - 1)]!.node)!;
  };
  const room = [60, 260, IMPOSTORS_READY ? 700 : 1600];
  const near = TREE_NAMES.map((name) => [0, 1, 2].map((lod) => new Batch(ctx, geometry(name, lod), material, room[lod]!, LAYER.DETAIL)));
  const shade = TREE_NAMES.map((name) => [1, 2].map((lod) => new Batch(ctx, geometry(name, lod), material, lod === 1 ? 120 : 900, LAYER.SHADOW_ONLY, depth)));
  const boards = new Batch(ctx, new PlaneGeometry(1, 1), impostorMaterial(ctx, sun, models), 9000, LAYER.DETAIL);
  const kinds = new InstancedBufferAttribute(new Float32Array(9000 * 2), 2);
  boards.mesh.geometry.setAttribute('kind', kinds);

  const all = [...near.flat(), ...shade.flat(), boards];
  const index = new Map(TREE_NAMES.map((name, i) => [name, i]));
  let filledAt = Number.NaN;
  let filledOrigin = Number.NaN;

  return (playerS) => {
    const at = Math.floor(playerS / REFILL) * REFILL;
    if (at === filledAt && ctx.space.originS === filledOrigin) return;
    filledAt = at;
    filledOrigin = ctx.space.originS;
    for (const batch of all) batch.begin();
    for (const tree of trees) {
      const ahead = tree.s - playerS;
      if (ahead < -60) continue;
      if (ahead > reach) break;
      const kind = index.get(tree.type)!;
      const z = ctx.space.toZ(tree.s);
      const far = Math.hypot(ahead, tree.x);
      if (ahead > -14) {
        if (far < (IMPOSTORS_READY ? levels[2] : FAR)) near[kind]![far < levels[0] ? 0 : far < levels[1] ? 1 : 2]!.add(tree, z);
        else if (IMPOSTORS_READY) {
          const i = boards.add(tree, z, false);
          if (i >= 0) kinds.setXY(i, kind, tree.yaw);
        }
      }
      if (far < SHADOW_REACH && Math.abs(tree.x) < 95) shade[kind]![far < 34 ? 0 : 1]!.add(tree, z);
    }
    kinds.needsUpdate = true;
    for (const batch of all) batch.commit();
  };
}
