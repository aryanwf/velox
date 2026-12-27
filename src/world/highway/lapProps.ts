import { Color, InstancedMesh, Matrix4, Quaternion, Vector3, type BufferGeometry, type Material, type Scene } from 'three';
import { LAYER } from '../../core/stages';
import { VIEW } from './section';

/** Metres ahead that show in the paint and glass of the car. */
const PROBE_REACH = 170;
/** Metres ahead at which things still throw a shadow, and at which only tall ones do. */
const SHADOW_REACH = { small: 130, tall: 420 } as const;
/** Metres of height from which a thing counts as tall. */
const TALL = 5;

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
  private readonly blocks: { readonly mesh: InstancedMesh; readonly index: number; readonly count: number }[] = [];
  private readonly blockCount: number;
  /** False until every block has been to the GPU once. */
  private sent = false;
  private readonly shadowReach: number;

  constructor(
    scene: Scene,
    private readonly lap: number,
    /** Metres ahead at which it is still drawn. */
    private readonly reach: number,
    geometry: BufferGeometry,
    material: Material,
    private readonly layer: number,
    props: readonly Prop[],
    name: string,
    /** Metres that one of them stretches ahead of its place. */
    private readonly length = 0,
  ) {
    geometry.computeBoundingBox();
    this.shadowReach = geometry.boundingBox!.max.y > TALL ? SHADOW_REACH.tall : SHADOW_REACH.small;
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
      mesh.receiveShadow = layer === LAYER.GROUND;
      scene.add(mesh);
      this.blocks.push({ mesh, index, count: list.length });
    }
  }

  /** `lapStart` is the render z of the start of the lap that `from` belongs to; `from` is where the view starts within that lap. */
  show(lapStart: number, from: number): void {
    // The first frame sends every block to the GPU, those out of sight without drawing them. Later that would cost a hitch.
    const first = !this.sent;
    this.sent = true;
    for (const { mesh, index, count } of this.blocks) {
      const start = index * BLOCK;
      // Near the end of the lap, the first blocks of the next one come into view.
      const at = start + BLOCK + this.length < from ? start + this.lap : start;
      const inView = at <= from + this.reach;
      mesh.visible = inView || first;
      mesh.count = inView ? count : 0;
      mesh.position.z = lapStart - at;
      // Render makes casters of all solid things, by giving them a depth material. Only the near ones are worth it.
      if (mesh.customDepthMaterial) mesh.castShadow = at < from + VIEW.behind + this.shadowReach;
      // Those further away stay out of the reflections on the car, for which everything in reach is drawn once more.
      if (this.layer === LAYER.DETAIL) mesh.layers.set(at < from + VIEW.behind + PROBE_REACH ? LAYER.DETAIL : LAYER.DETAIL_NO_REFLECT);
    }
  }
}
