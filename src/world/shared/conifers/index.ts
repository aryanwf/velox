import { Color, InstancedBufferAttribute, PlaneGeometry, type IUniform } from 'three';
import { LAYER } from '../../../core/stages';
import type { GameContext } from '../../../core/types';
import { Batch, type Placed } from '../batch';
import { impostorMaterial, treeMaterials } from './materials';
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
  /** Metres to which trees throw shadows; 0 on a map without shadow maps. */
  readonly shadows?: number;
}

/** Metres at which a tree drops to the next level. The last one is the impostor. */
const LEVELS = { low: [0, 26, 90], medium: [18, 45, 120], high: [30, 72, 160], ultra: [45, 110, 230] } as const;
/** Fills everything again after this many metres. */
const REFILL = 6;
const BEHIND = { seen: 14, shading: 60 } as const;
/** Trees further from the road than this cannot reach it with their shadow. */
const SHADOW_SIDE = 95;
const MAX_IMPOSTORS = 9000;

/**
 * Draws a forest. `trees` holds the whole route, sorted by s; those near the player are copied into instanced meshes
 * as it moves. Call the returned function every frame with the player's s.
 */
export function createConifers(ctx: GameContext, models: ConiferModels, trees: readonly Tree[], options: ConiferOptions = {}): (playerS: number) => void {
  const { glow = { value: new Color(1, 0.72, 0.52) }, shadows = 0 } = options;
  const { material, depth } = treeMaterials(ctx, glow, models);
  const levels = LEVELS[ctx.quality.name];
  const reach = ctx.quality.drawDistance + 40;
  const geometry = (name: TreeName, lod: number) => {
    const { lods } = TREES[name];
    return models.nodes.get(lods[Math.min(lod, lods.length - 1)]!.node)!;
  };
  const near = TREE_NAMES.map((name) => [60, 260, 700].map((room, lod) => new Batch(ctx, geometry(name, lod), material, room, LAYER.DETAIL)));
  const shade = shadows > 0
    ? TREE_NAMES.map((name) => [120, 900].map((room, i) => new Batch(ctx, geometry(name, i + 1), material, room, LAYER.SHADOW_ONLY, depth)))
    : [];
  const boards = new Batch(ctx, new PlaneGeometry(1, 1), impostorMaterial(ctx, glow, models), MAX_IMPOSTORS, LAYER.DETAIL);
  /** Which tree, and how it is turned. */
  const kinds = new InstancedBufferAttribute(new Float32Array(MAX_IMPOSTORS * 2), 2);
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
      if (ahead < -BEHIND.shading) continue;
      if (ahead > reach) break;
      const kind = index.get(tree.type)!;
      const z = ctx.space.toZ(tree.s);
      const far = Math.hypot(ahead, tree.x);
      if (ahead > -BEHIND.seen) {
        if (far < levels[2]) near[kind]![far < levels[0] ? 0 : far < levels[1] ? 1 : 2]!.add(tree, z);
        else {
          const i = boards.add(tree, z, false);
          if (i >= 0) kinds.setXY(i, kind, tree.yaw);
        }
      }
      if (far < shadows && Math.abs(tree.x) < SHADOW_SIDE) shade[kind]![far < 22 ? 0 : 1]!.add(tree, z);
    }
    kinds.needsUpdate = true;
    for (const batch of all) batch.commit();
  };
}
