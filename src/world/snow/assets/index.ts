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

export { BOULDERS, ROADSIDE, SPECTATORS };
