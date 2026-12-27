import { RepeatWrapping, SRGBColorSpace, TextureLoader, type BufferGeometry, type Texture } from 'three';
import { loadGeometry } from '../batch';
import branchesAlbedo from './branches_albedo.webp?url';
import branchesNormal from './branches_normal.webp?url';
import branchesPacked from './branches_packed.webp?url';
import impostorsAlbedo from './impostors_albedo.webp?url';
import impostorsNormal from './impostors_normal.webp?url';
import { TREES } from './meta';
import treesUrl from './trees.glb?url';

/**
 * Snowy conifers, made by `python tools/blender/snow/build.py`. Metres, +Y up, origin at the foot of the trunk.
 *
 * TEXCOORD_0 is in the branch atlas, with V running down as in glTF. COLOR_0 is data, not colour: R ambient occlusion,
 * G sway in the wind, B random phase per branch, A distance along the branch. Normals point out of the crown on
 * purpose and are not flipped on back faces. Impostors have their normals in the axes of the model.
 */
const TEXTURES = {
  /** sRGB with alpha. */
  branchesAlbedo,
  /** Tangent space, +Y up. */
  branchesNormal,
  /** R ambient occlusion, G roughness, B snow. */
  branchesPacked,
  /** sRGB with alpha, unlit; eight views per tree. */
  impostorsAlbedo,
  impostorsNormal,
} as const;

/** Alpha cut the textures are made for. */
export const ALPHA_CUT = 0.4;

export type TreeName = keyof typeof TREES;
export const TREE_NAMES = Object.keys(TREES) as TreeName[];

export interface ConiferModels {
  readonly nodes: ReadonlyMap<string, BufferGeometry>;
  readonly textures: Readonly<Record<keyof typeof TEXTURES, Texture>>;
}

export async function loadConifers(): Promise<ConiferModels> {
  const loader = new TextureLoader();
  const textures = {} as Record<keyof typeof TEXTURES, Texture>;
  const [nodes] = await Promise.all([
    loadGeometry([treesUrl]),
    ...(Object.keys(TEXTURES) as (keyof typeof TEXTURES)[]).map(async (name) => {
      const texture = await loader.loadAsync(TEXTURES[name]);
      texture.flipY = false;
      texture.anisotropy = 4;
      if (name.startsWith('branches')) texture.wrapT = RepeatWrapping;
      if (name.endsWith('Albedo')) texture.colorSpace = SRGBColorSpace;
      textures[name] = texture;
    }),
  ]);
  return { nodes, textures };
}
