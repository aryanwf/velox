import { Color, InstancedMesh, Matrix4, Quaternion, Vector3, type BufferGeometry, type Material, type Scene } from 'three';

/** Length of road that is switched on and off as one. */
const BLOCK = 256;

export interface Prop {
  /** Distance within the lap. */
  readonly s: number;
  readonly x: number;
  readonly y?: number;
  /** Radians, + turns the front to the left. */
  readonly yaw?: number;
  readonly scale?: number | readonly [number, number, number];
  readonly color?: Color;
}

const UP = new Vector3(0, 1, 0);

/**
 * One kind of thing that stands along the lap, in blocks that are built once and shown while they are within reach.
 * Nothing is uploaded while driving.
 */
export class LapProps {
  private readonly blocks: { readonly mesh: InstancedMesh; readonly index: number }[] = [];
  private readonly blockCount: number;

  constructor(
    scene: Scene,
    private readonly lap: number,
    /** Metres ahead at which it is still drawn. */
    private readonly reach: number,
    geometry: BufferGeometry,
    material: Material,
    layer: number,
    props: readonly Prop[],
    name: string,
  ) {
    this.blockCount = Math.ceil(lap / BLOCK);
    const sorted = new Map<number, Prop[]>();
    for (const prop of props) {
      const index = Math.min(this.blockCount - 1, Math.floor((((prop.s % lap) + lap) % lap) / BLOCK));
      const list = sorted.get(index);
      if (list) list.push(prop);
      else sorted.set(index, [prop]);
    }
    const matrix = new Matrix4();
    const position = new Vector3();
    const rotation = new Quaternion();
    const scale = new Vector3();
    for (const [index, list] of sorted) {
      const mesh = new InstancedMesh(geometry, material, list.length);
      list.forEach((prop, i) => {
        const s = ((prop.s % lap) + lap) % lap;
        position.set(prop.x, prop.y ?? 0, index * BLOCK - s);
        rotation.setFromAxisAngle(UP, prop.yaw ?? 0);
        if (typeof prop.scale === 'object') scale.set(...(prop.scale as [number, number, number]));
        else scale.setScalar(prop.scale ?? 1);
        mesh.setMatrixAt(i, matrix.compose(position, rotation, scale));
        if (prop.color) mesh.setColorAt(i, prop.color);
      });
      mesh.name = `highway-${name}`;
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.layers.set(layer);
      scene.add(mesh);
      this.blocks.push({ mesh, index });
    }
  }

  /** `lapStart` is the render z of the start of the lap that `from` belongs to; `from` is where the view starts within that lap. */
  show(lapStart: number, from: number): void {
    for (const { mesh, index } of this.blocks) {
      const start = index * BLOCK;
      // Near the end of the lap, the first blocks of the next one come into view.
      const at = start + BLOCK < from ? start + this.lap : start;
      mesh.visible = at <= from + this.reach;
      mesh.position.z = lapStart - at;
    }
  }
}
