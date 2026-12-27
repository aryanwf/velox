import { Group, Mesh } from 'three';
import { describe, expect, it } from 'vitest';
import { LAYER } from '../../src/core/stages';
import { rankOf } from '../../src/render/drawOrder';

const mesh = (name: string, layer: number, placement?: string, parent?: Group) => {
  const object = new Mesh();
  object.name = name;
  object.layers.set(layer);
  parent?.add(object);
  return rankOf({ object, material: { id: 1, userData: { placement } } });
};

describe('draw order', () => {
  it('puts cars before props, props before walls, and the ground last', () => {
    const hero = new Group();
    hero.name = 'hero';
    const order = [
      mesh('body', LAYER.DETAIL_NO_REFLECT, 'fixed', hero),
      mesh('rivals-gt-mid-body', LAYER.DETAIL_NO_REFLECT, 'vehicle'),
      mesh('lamp', LAYER.DETAIL, 'rigid'),
      mesh('', LAYER.SHARED, 'road'),
      mesh('road', LAYER.GROUND, 'road'),
    ];
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(new Set(order).size).toBe(order.length);
  });
});
