import type { Object3D, WebGLRenderer } from 'three';
import { LAYER } from '../core/stages';
import type { Placement } from '../core/types';

/** What three.js hands to a sort function. */
interface Item {
  readonly id: number;
  readonly object: Object3D;
  readonly material: { readonly id: number; readonly userData?: Record<string, unknown> };
  readonly groupOrder: number;
  readonly renderOrder: number;
  readonly z: number;
}

/**
 * Near things first. What they cover is then never lit, which is where most of the time goes. Whatever has to be drawn
 * in a certain order for the picture says so with renderOrder, and that comes before this.
 */
const RANK = { car: 0, traffic: 1, props: 2, walls: 3, ground: 4 } as const;

export function rankOf({ object, material }: Pick<Item, 'object' | 'material'>): number {
  const { name } = object;
  if (name.startsWith('rivals-') || name.startsWith('traffic-')) return RANK.traffic;
  const { mask } = object.layers;
  if (mask === 1 << LAYER.GROUND) return RANK.ground;
  // Instances along the whole street have no depth of their own to go by. The long rows behind everything else come late.
  if (mask === 1 << LAYER.SHARED && (material.userData?.['placement'] as Placement | undefined) === 'road') return RANK.walls;
  for (let top: Object3D | null = object; top; top = top.parent) if (top.name === 'hero') return RANK.car;
  return RANK.props;
}

/** Sorts what is opaque by how near it usually is, then by material as three.js does, to change shaders rarely. */
export function useDrawOrder(renderer: WebGLRenderer): void {
  const ranks = new WeakMap<Object3D, number>();
  const rank = (item: Item): number => {
    let found = ranks.get(item.object);
    if (found === undefined) ranks.set(item.object, (found = rankOf(item)));
    return found;
  };
  // Depths are compared rather than subtracted: the difference would be a new number in memory for every comparison.
  renderer.setOpaqueSort(((a: Item, b: Item) =>
    a.groupOrder - b.groupOrder || a.renderOrder - b.renderOrder || rank(a) - rank(b) || a.material.id - b.material.id || (a.z > b.z ? 1 : a.z < b.z ? -1 : 0) || a.id - b.id) as never);
}
