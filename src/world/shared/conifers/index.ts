import { Color, InstancedBufferAttribute, PlaneGeometry, type IUniform, type MeshDepthMaterial, type Vector3 } from 'three';
import { LAYER } from '../../../core/stages';
import type { MakeStandIn } from '../../../core/standIns';
import type { GameContext } from '../../../core/types';
import { Batch, type Placed } from '../batch';
import { impostorMaterials, treeMaterials } from './materials';
import { TREES } from './meta';
import { TREE_NAMES, type ConiferModels, type TreeName } from './models';

export { loadConifers, TREE_NAMES, type ConiferModels, type TreeName } from './models';
export { TREES };

export interface Tree extends Placed {
  readonly type: TreeName;
}

export interface ConiferOptions {
  /** Colour of the sunlight that comes through the needles. Black for none. */
  readonly glow?: IUniform<Color>;
  /** On a map with shadow maps: metres to which trees throw shadows, and the direction towards the sun, in render space. */
  readonly shadows?: { readonly reach: number; readonly sun: IUniform<Vector3> };
}

/** Metres at which a tree drops to the next level. The last one is the impostor. */
const LEVELS = { low: [0, 18, 55], medium: [14, 34, 75], high: [18, 42, 85], ultra: [40, 95, 200] } as const;
/** Fills everything again after this many metres. */
const REFILL = 6;
const BEHIND = { seen: 14, shading: 60 } as const;
/** Trees further from the road than this cannot reach it with their shadow. */
const SHADOW_SIDE = 95;
const MAX_IMPOSTORS = 9000;
/** Metres to which a model throws the shadow; beyond, a flat card turned to the sun does. */
const SOLID_SHADOW = 60;
const MAX_CARDS = 2500;

/**
 * Draws a forest. `trees` holds the whole route, sorted by s; those near the player are copied into instanced meshes
 * as it moves. Call the returned function every frame with the player's s.
 */
export function createConifers(ctx: GameContext, models: ConiferModels, trees: readonly Tree[], options: ConiferOptions = {}): (playerS: number) => void {
  const { glow = { value: new Color(1, 0.72, 0.52) }, shadows } = options;
  const { material, depth } = treeMaterials(ctx, glow, models);
  const levels = LEVELS[ctx.quality.name];
  const reach = ctx.quality.drawDistance + 40;
  const geometry = (name: TreeName, lod: number) => {
    const { lods } = TREES[name];
    return models.nodes.get(lods[Math.min(lod, lods.length - 1)]!.node)!;
  };
  const near = TREE_NAMES.map((name) => [60, 260, 700].map((room, lod) => new Batch(ctx, geometry(name, lod), material, room, LAYER.DETAIL)));
  // In the reflections the nearer two levels are one step simpler, while that is on trial (core/standIns.ts).
  TREE_NAMES.forEach((name, i) => {
    for (const lod of [0, 1]) near[i]![lod]!.mesh.userData['standIn'] = (() => ({ geometry: geometry(name, lod + 1) })) satisfies MakeStandIn;
  });
  const shade = shadows
    ? TREE_NAMES.map((name) => [60, 300].map((room, i) => new Batch(ctx, geometry(name, i + 1), material, room, LAYER.SHADOW_ONLY, depth)))
    : [];
  const flat = impostorMaterials(ctx, glow, models, shadows?.sun ?? null);
  /** `kinds` says which tree a card shows, and how it is turned. */
  const cards = (max: number, layer: number, castDepth?: MeshDepthMaterial) => {
    const batch = new Batch(ctx, new PlaneGeometry(1, 1), flat.material, max, layer, castDepth);
    const kinds = new InstancedBufferAttribute(new Float32Array(max * 2), 2);
    batch.mesh.geometry.setAttribute('kind', kinds);
    const add = (tree: Tree, kind: number, z: number) => {
      const i = batch.add(tree, z, false);
      if (i >= 0) kinds.setXY(i, kind, tree.yaw);
    };
    return { batch, kinds, add };
  };
  const boards = cards(MAX_IMPOSTORS, LAYER.DETAIL);
  const boardShade = flat.depth ? cards(MAX_CARDS, LAYER.SHADOW_ONLY, flat.depth) : null;
  const flats = boardShade ? [boards, boardShade] : [boards];

  const all = [...near.flat(), ...shade.flat(), ...flats.map(({ batch }) => batch)];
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
      if (ahead < -BEHIND.shading) continue;
      if (ahead > reach) break;
      const kind = index.get(tree.type)!;
      const z = ctx.space.toZ(tree.s);
      const far = Math.hypot(ahead, tree.x);
      if (ahead > -BEHIND.seen) {
        if (far < levels[2]) near[kind]![far < levels[0] ? 0 : far < levels[1] ? 1 : 2]!.add(tree, z);
        else boards.add(tree, kind, z);
      }
      if (!shadows || far > shadows.reach || Math.abs(tree.x) > SHADOW_SIDE) continue;
      if (far < SOLID_SHADOW) shade[kind]![far < 22 ? 0 : 1]!.add(tree, z);
      else boardShade?.add(tree, kind, z);
    }
    for (const { kinds } of flats) kinds.needsUpdate = true;
    for (const batch of all) batch.commit();
  };
}
