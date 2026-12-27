import { BoxGeometry, Group, Mesh, type BufferGeometry } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { finishLine } from '../core/finishLine';
import { LAYER } from '../core/stages';
import type { GameContext } from '../core/types';

const box = (w: number, h: number, l: number, x: number, y: number, z = 0) => new BoxGeometry(w, h, l).translate(x, y, z);

/** An arch with light strips over a chequered line. Returns a function that places it, or hides it for null. */
export function createFinishLine(ctx: GameContext): (s: number | null) => void {
  const { surfaces, scene, space, track } = ctx;
  const group = new Group();
  group.name = 'finish-line';
  const add = (parts: BufferGeometry[], material: ReturnType<typeof surfaces.standard>, layer: number) => {
    const mesh = new Mesh(mergeGeometries(parts) as BufferGeometry, material);
    mesh.layers.set(layer);
    group.add(mesh);
  };
  // From the edge on the left to the widest the road ever gets on the right.
  const left = track.edge(0, -1) - 0.8;
  const right = track.halfWidth(0) + 0.8;
  const middle = (left + right) / 2;
  const width = right - left;
  const dark = surfaces.standard({ color: 0x14171a, roughness: 0.5, metalness: 0.4 });
  const glow = surfaces.standard({ color: 0x201808, emissive: 0xffe2b0, emissiveIntensity: 7 }, 'none');
  const white = surfaces.standard({ color: 0xd8d8d0, roughness: 0.6 });
  add([box(0.5, 7, 0.5, left, 3.5), box(0.5, 7, 0.5, right, 3.5), box(width + 0.5, 1, 0.5, middle, 6.6)], dark, LAYER.DETAIL);
  add([box(width - 0.6, 0.12, 0.08, middle, 6.05, 0.26), box(0.1, 5.6, 0.08, left + 0.2, 3.1, 0.28), box(0.1, 5.6, 0.08, right - 0.2, 3.1, 0.28)], glow, LAYER.DETAIL);
  const squares: BufferGeometry[] = [];
  for (let row = 0; row < 3; row++) {
    for (let i = row % 2; i < Math.floor((width - 1.6) / 0.8); i += 2) squares.push(box(0.8, 0.01, 0.8, left + 1.2 + i * 0.8, 0.015, (row - 1) * 0.8));
  }
  add(squares, white, LAYER.DETAIL_NO_REFLECT);
  group.visible = false;
  scene.add(group);
  return (s) => {
    // The snow stage has a painted arch of its own there.
    const painted = track.map === 'snow' && s === finishLine(track);
    const near = s !== null && !painted && Math.abs(s - ctx.space.toS(space.pivotZ)) < 900;
    group.visible = near;
    if (near) group.position.z = space.toZ(s);
  };
}
