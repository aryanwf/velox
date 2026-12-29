import { Vector3, type BufferAttribute, type Mesh, type Object3D } from 'three';

/** Places of 'interior' and 'mirror' in the zones of heroMaterial.ts. */
const INTERIOR = 13;
const MIRROR = 24;

interface Move {
  /** y and z given to road.mirror_inside() in tools/blender, where the model files have the mirror. */
  readonly mount: readonly [number, number];
  /** Middle of the glass, from there to here. */
  readonly glass: readonly [number, number, number];
  readonly scale: number;
  /** Where the stem meets the windscreen. */
  readonly foot: readonly [y: number, z: number];
}

/**
 * Where these three cars carry it, the mirror inside is almost beside the driver and partly or mostly out of the picture.
 * Out at the windscreen it is whole in it.
 */
export const MOVES = {
  muscle: { mount: [1.205, 0.005], glass: [-0.06, 1.175, -0.12], scale: 0.8, foot: [1.252, -0.06] },
  rally: { mount: [1.268, -0.045], glass: [-0.075, 1.235, -0.19], scale: 0.8, foot: [1.322, -0.12] },
  gt: { mount: [1.148, 0.095], glass: [-0.075, 1.115, -0.065], scale: 0.8, foot: [1.19, 0.01] },
} as const satisfies Record<string, Move>;

/** Moves the mirror inside, its back and its stem, in every level of detail of a car's model. Call once. */
export function moveInsideMirror(model: Object3D, { mount: [y, z], glass, scale, foot }: Move): void {
  // Where road.mirror_inside() puts the middle of the glass, and the two ends of the stem.
  const from = new Vector3(0, y - 0.012, z + 0.022);
  const low = new Vector3(0, y + 0.012, z);
  const high = new Vector3(0, y + 0.045, z - 0.03);
  const to = new Vector3(...glass);
  const lowNow = low.clone().sub(from).multiplyScalar(scale).add(to);
  const highNow = new Vector3(glass[0], ...foot);
  const at = new Vector3();
  const axis = new Vector3();
  for (const name of ['body', 'mid_body', 'far_body']) {
    const mesh = model.getObjectByName(name) as Mesh | undefined;
    // Stand-ins in tests have no zones.
    const uv1 = mesh?.geometry.getAttribute('uv1');
    if (!mesh || !uv1) continue;
    const position = mesh.geometry.getAttribute('position') as BufferAttribute;
    for (let i = 0; i < position.count; i++) {
      at.fromBufferAttribute(position, i);
      const zone = Math.floor(uv1.getX(i) * 32 + 1e-3);
      if (zone !== INTERIOR && zone !== MIRROR) continue;
      const [across, up, on] = [Math.abs(at.x), at.y - y, at.z - z];
      // Tight around what road.mirror_inside() makes: the trim above and beside it stays.
      const stem = across > 0.002 && across < 0.008 && up > 0.005 && up < 0.05 && on > -0.037 && on < 0.007;
      const rest = across < 0.11 && up > -0.043 && up < 0.02 && on > -0.002 && on < 0.026;
      // The stem has to reach from the mirror to the glass at its new slant.
      if (stem) {
        const along = (at.y - low.y) / (high.y - low.y);
        at.sub(axis.lerpVectors(low, high, along)).add(axis.lerpVectors(lowNow, highNow, along));
      } else if (rest) at.sub(from).multiplyScalar(scale).add(to);
      else continue;
      position.setXYZ(i, at.x, at.y, at.z);
    }
    mesh.geometry.computeBoundingBox();
    mesh.geometry.computeBoundingSphere();
  }
}
