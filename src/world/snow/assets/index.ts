/**
 * Boulders, roadside and spectators, made by `python tools/blender/snow/build.py`. The trees are in ../../shared/conifers.
 *
 * Metres, +Y up, origin on the ground (geometry goes a little below it), front towards +Z. POSITION, NORMAL, COLOR_0
 * (linear RGB, occlusion included), and `_mask` = R takes the instance colour, G roughness, B snow, A moves in the wind.
 */
import bouldersUrl from './boulders.glb?url';
import { BOULDERS, ROADSIDE, SPECTATORS } from './meta';
import roadsideUrl from './roadside.glb?url';
import spectatorsUrl from './spectators.glb?url';

export const SNOW_MODELS = [bouldersUrl, roadsideUrl, spectatorsUrl] as const;

/** The arrow boards point where the road goes; 1 is an easy bend, 3 a sharp one. */
export const ARROWS = {
  left: ['arrow_left_1', 'arrow_left_2', 'arrow_left_3'],
  right: ['arrow_right_1', 'arrow_right_2', 'arrow_right_3'],
} as const satisfies Record<'left' | 'right', readonly (keyof typeof ROADSIDE)[]>;

export { BOULDERS, ROADSIDE, SPECTATORS };
