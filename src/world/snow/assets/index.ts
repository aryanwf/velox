/**
 * Models and textures of the snow map, made by `python tools/blender/snow/build.py`.
 *
 * All models: metres, +Y up, origin on the ground (geometry goes a little below it), front towards +Z.
 * Texture coordinates follow glTF (V runs down), so set `flipY = false` on every texture.
 *
 * Trees (`trees.glb`): POSITION, NORMAL, TEXCOORD_0 into the branch atlas (V of the bark repeats: RepeatWrapping), and
 *   COLOR_0 = R ambient occlusion, G wind sway (continuous between trunk and branch), B random phase per branch,
 *   A distance along the branch (0 at the trunk: scale phase-dependent flutter by it). This is data, not colour, so
 *   keep `vertexColors` off and read the attribute in the shader.
 *   Normals point out of the crown on purpose. Do not flip them on back faces (three does so for DoubleSide).
 *
 * Boulders, roadside, spectators: POSITION, NORMAL, COLOR_0 (linear RGB, occlusion included), and `_mask` =
 *   R takes the instance colour, G roughness, B snow, A moves in the wind (tape, flag, raised arms).
 */
import bouldersUrl from './boulders.glb?url';
import branchesAlbedo from './branches_albedo.webp?url';
import branchesNormal from './branches_normal.webp?url';
import branchesPacked from './branches_packed.webp?url';
import impostorsAlbedo from './impostors_albedo.webp?url';
import impostorsNormal from './impostors_normal.webp?url';
import { BOULDERS, FRONDS, IMPOSTORS, ROADSIDE, SPECTATORS, TREES } from './meta';
import roadsideUrl from './roadside.glb?url';
import spectatorsUrl from './spectators.glb?url';
import treesUrl from './trees.glb?url';

export interface ModelInfo {
  /** Above the ground, metres. */
  readonly height: number;
  /** Farthest point from the vertical axis, metres. */
  readonly radius: number;
  /** Bounding box, x y z, including what is below the ground. */
  readonly size: readonly [number, number, number];
  /** Node names in the GLB, nearest level first. */
  readonly lods: readonly { readonly node: string; readonly triangles: number }[];
}

export interface Impostor {
  /** Size of the whole cell in metres. The trunk stands in the middle of the width. */
  readonly width: number;
  readonly height: number;
  /** Height of the lower edge of the cell above the ground, metres; below zero. */
  readonly base: number;
  /**
   * u0, v0 (upper left), u1, v1 (lower right) for the 8 views. In view k the camera stands at
   * (sin a, 0, cos a) from the tree, a = k * 45 degrees, in the axes of the model.
   */
  readonly cells: readonly (readonly [number, number, number, number])[];
}

export const SNOW_MODELS = { trees: treesUrl, boulders: bouldersUrl, roadside: roadsideUrl, spectators: spectatorsUrl } as const;

export const SNOW_TEXTURES = {
  /** 2048 x 2048, for the trees. sRGB with alpha. */
  branchesAlbedo,
  /** Tangent space, +Y up (OpenGL). Linear. */
  branchesNormal,
  /** R ambient occlusion, G roughness, B snow. Linear. */
  branchesPacked,
  /** 2048 x 1280. sRGB with alpha, unlit; the occlusion of the crown is included. */
  impostorsAlbedo,
  /** Normals in the axes of the model, not of the view: turn them with the instance. Linear. */
  impostorsNormal,
} as const;

/** Alpha cut the textures are made for. */
export const ALPHA_CUT = 0.4;

/** The arrow boards point where the road goes; 1 is an easy bend, 3 a sharp one. */
export const ARROWS = {
  left: ['arrow_left_1', 'arrow_left_2', 'arrow_left_3'],
  right: ['arrow_right_1', 'arrow_right_2', 'arrow_right_3'],
} as const satisfies Record<'left' | 'right', readonly (keyof typeof ROADSIDE)[]>;

export { BOULDERS, FRONDS, IMPOSTORS, ROADSIDE, SPECTATORS, TREES };

export type TreeName = keyof typeof TREES;
export type BoulderName = keyof typeof BOULDERS;
export type RoadsideName = keyof typeof ROADSIDE;
export type SpectatorName = keyof typeof SPECTATORS;
