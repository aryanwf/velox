import { DoubleSide, FrontSide, Vector4, type Color, type IUniform } from 'three';
import type { GameContext, SurfaceExtension } from '../../../core/types';
import { ALPHA_CUT, TREE_NAMES, type ConiferModels } from './models';
import { IMPOSTORS } from './meta';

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
uniform vec3 uGlowColor;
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

export function treeMaterials(ctx: GameContext, glow: IUniform<Color>, { textures }: ConiferModels) {
  const wind = (vertex: string) =>
    WIND_VERTEX + vertex.replace('#include <begin_vertex>', `#include <begin_vertex>\n${WIND_MOVE}`);
  const extension: SurfaceExtension = {
    key: 'conifer',
    patch(shader) {
      Object.assign(shader.uniforms, { uGlowColor: glow, uPackedMap: { value: textures.branchesPacked } });
      shader.vertexShader = wind(shader.vertexShader);
      shader.fragmentShader = shader.fragmentShader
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
    { key: 'conifer', patch: (shader) => void (Object.assign(shader.uniforms, ctx.uniforms), (shader.vertexShader = wind(shader.vertexShader))) },
    'rigid', shared,
  );
  return { material, depth };
}

/** A flat picture of a whole tree that faces the camera, from the nearest of eight sides. */
export function impostorMaterial(ctx: GameContext, glow: IUniform<Color>, { textures }: ConiferModels) {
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
      key: 'conifer-impostor',
      patch(shader) {
        Object.assign(shader.uniforms, { uGlowColor: glow, uCells: { value: cells }, uSizes: { value: sizes }, uNormals: { value: textures.impostorsNormal } });
        shader.vertexShader = /* glsl */ `
          attribute vec2 kind;
          uniform vec4 uCells[${count}];
          uniform vec4 uSizes[${count}];
          varying vec2 vSpin;
        ` + shader.vertexShader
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
        shader.fragmentShader = shader.fragmentShader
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
