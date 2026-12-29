import { Color, InstancedBufferAttribute, InstancedMesh, Matrix4, Quaternion, Vector3, type BufferGeometry, type Material, type Scene } from 'three';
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
const WHITE = new Color(1, 1, 1);

/** The things of one block of road, ready to be copied. */
interface Block {
  /** Distance within the lap at which it begins. */
  readonly start: number;
  readonly count: number;
  /** 16 numbers each; z is measured from the start of the block. */
  readonly matrices: Float32Array;
  readonly colors: Float32Array | null;
}

/** Where in view one thing is drawn, for moving it. */
export interface Spot {
  /** The draw it is in, or -1. */
  window: number;
  /** Its place among the instances of that draw, and how often the draw had been filled when it was found. */
  index: number;
  fills: number;
  /** Metres that its block lies behind the first one of the draw, and the start of its block within the lap. */
  back: number;
  start: number;
}

export const createSpot = (): Spot => ({ window: -1, index: 0, fills: 0, back: 0, start: 0 });

/** One draw: the blocks in view that are alike in what they show up in. */
interface Window {
  readonly mesh: InstancedMesh;
  /** Where the nearest of its blocks begins, and how many blocks it holds. */
  from: number;
  blocks: number;
  /** The first of its blocks among those in view, and how often its places have been written. */
  first: number;
  fills: number;
  /** What to send again after things in it were moved. */
  readonly moved: { start: number; count: number };
  probe: boolean;
  casts: boolean;
}

/**
 * One kind of thing that stands along the lap. It is made once, in blocks of road; the blocks within reach are drawn
 * together. Only when one enters or leaves are their places, a few kilobytes, sent to the GPU again, into buffers that
 * are there from the start.
 */
export class LapProps {
  private readonly blocks: Block[] = [];
  /**
   * Blocks further away are left out of the reflections on the car, and out of the shadows, so there is a draw for each
   * of: in both, in one of them, in neither.
   */
  private readonly windows: Window[] = [];
  /** False until every buffer has been to the GPU once. */
  private sent = false;
  private readonly shadowReach: number;
  /** Light that is added up is drawn from far to near. */
  private readonly backwards: boolean;
  /** The blocks in view, nearest first, and where each begins. */
  private readonly inView: Block[] = [];
  private readonly places: number[] = [];
  /** For every thing, in the order given: its block and its place in it. */
  private readonly homes: { block: Block; index: number }[] = [];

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
    this.backwards = material.transparent;
    const slots = Math.ceil(lap / BLOCK);
    const sorted = new Map<number, Prop[]>();
    const order = new Map(props.map((prop, i) => [prop, i]));
    for (const prop of props) {
      const index = Math.min(slots - 1, Math.floor((((prop.s % lap) + lap) % lap) / BLOCK));
      const list = sorted.get(index);
      if (list) list.push(prop);
      else sorted.set(index, [prop]);
    }
    const colored = props.some((prop) => prop.color);
    const matrix = new Matrix4();
    const position = new Vector3();
    const rotation = new Quaternion();
    const scale = new Vector3();
    for (const [index, list] of [...sorted].sort(([a], [b]) => a - b)) {
      const matrices = new Float32Array(list.length * 16);
      const colors = colored ? new Float32Array(list.length * 3) : null;
      const block = { start: index * BLOCK, count: list.length, matrices, colors };
      list.forEach((prop, i) => {
        this.homes[order.get(prop)!] = { block, index: i };
        const s = ((prop.s % lap) + lap) % lap;
        position.set(prop.x, prop.y ?? 0, index * BLOCK - s);
        rotation.setFromAxisAngle(UP, prop.yaw ?? 0);
        if (typeof prop.scale === 'object') scale.set(...(prop.scale as [number, number, number]));
        else scale.setScalar(prop.scale ?? 1);
        matrix.compose(position, rotation, scale).toArray(matrices, i * 16);
        if (colors) (prop.color ?? WHITE).toArray(colors, i * 3);
      });
      this.blocks.push(block);
    }
    if (this.blocks.length === 0) return;

    // The most that can be in view at once: a run of blocks, one more for a short block at the end of the lap.
    const run = Math.floor((reach + BLOCK + length) / BLOCK) + 3;
    let room = 0;
    for (let first = 0; first < slots; first++) {
      let sum = 0;
      for (let i = 0; i < Math.min(run, slots); i++) sum += sorted.get((first + i) % slots)?.length ?? 0;
      room = Math.max(room, sum);
    }
    const count = 1 + (layer === LAYER.DETAIL ? 1 : 0) + (layer === LAYER.GROUND ? 0 : 1);
    for (let i = 0; i < count; i++) {
      const mesh = new InstancedMesh(geometry, material, room);
      if (colored) mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(room * 3).fill(1), 3);
      mesh.name = `highway-${name}`;
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.count = 0;
      mesh.layers.set(layer);
      mesh.receiveShadow = layer === LAYER.GROUND;
      scene.add(mesh);
      this.windows.push({ mesh, from: Number.NaN, blocks: 0, first: 0, fills: 0, moved: { start: 0, count: 0 }, probe: false, casts: false });
    }
  }

  /** `lapStart` is the render z of the start of the lap that `from` belongs to; `from` is where the view starts within that lap. */
  show(lapStart: number, from: number): void {
    const { blocks, windows, inView, places, lap } = this;
    if (blocks.length === 0) return;
    // The first frame sends every buffer to the GPU, empty ones without drawing them. Later that would cost a hitch.
    const first = !this.sent;
    this.sent = true;

    // Near the end of the lap, the first blocks of the next one come into view. They are the furthest.
    let n = 0;
    for (let turn = 0; turn < 2; turn++) {
      for (let i = 0; i < blocks.length; i++) {
        const block = blocks[i]!;
        const passed = block.start + BLOCK + this.length < from;
        if (passed !== (turn === 1)) continue;
        const at = passed ? block.start + lap : block.start;
        if (at > from + this.reach) continue;
        inView[n] = block;
        places[n++] = at;
      }
    }

    // Render makes casters of all solid things, by giving them a depth material.
    const shadows = windows[0]!.mesh.customDepthMaterial !== undefined;
    let next = 0;
    for (let w = 0; w < windows.length; w++) {
      const window = windows[w]!;
      const start = next;
      let probe = false;
      let casts = false;
      for (; next < n; next++) {
        const at = places[next]!;
        const reflected = this.layer === LAYER.DETAIL && at < from + VIEW.behind + PROBE_REACH;
        // Only the near ones are worth a shadow.
        const casting = shadows && at < from + VIEW.behind + this.shadowReach;
        if (next === start) {
          probe = reflected;
          casts = casting;
        } else if (reflected !== probe || casting !== casts) break;
      }
      this.fill(window, start, next - start);
      window.probe = probe;
      window.casts = casts;
    }

    for (let w = 0; w < windows.length; w++) {
      const { mesh, from: at, probe, casts } = windows[w]!;
      mesh.visible = mesh.count > 0 || first;
      if (mesh.count === 0) continue;
      mesh.position.z = lapStart - at;
      if (shadows) mesh.castShadow = casts;
      // Those further away stay out of the reflections on the car, for which everything in reach is drawn once more.
      if (this.layer === LAYER.DETAIL) mesh.layers.set(probe ? LAYER.DETAIL : LAYER.DETAIL_NO_REFLECT);
    }
  }

  /**
   * Looks up where the thing placed `prop`th is drawn, on the lap that the view starts in or on the `next` one. To be
   * called after `show`.
   */
  find(prop: number, next: boolean, out: Spot): boolean {
    const home = this.homes[prop]!;
    for (let w = 0; w < this.windows.length; w++) {
      const { first, blocks, fills } = this.windows[w]!;
      let used = 0;
      for (let i = 0; i < blocks; i++) {
        const k = this.backwards ? first + blocks - 1 - i : first + i;
        const block = this.inView[k]!;
        if (block === home.block && this.places[k]! >= this.lap === next) {
          out.window = w;
          out.index = used + home.index;
          out.fills = fills;
          out.back = this.windows[w]!.from - this.places[k]!;
          out.start = block.start;
          return true;
        }
        used += block.count;
      }
    }
    out.window = -1;
    return false;
  }

  /** Draws the thing at a spot elsewhere: `matrix` as for a prop, with z measured from the start of its block. */
  move(spot: Spot, matrix: Matrix4): void {
    const matrices = this.windows[spot.window]!.mesh.instanceMatrix.array as Float32Array;
    matrix.toArray(matrices, spot.index * 16);
    matrices[spot.index * 16 + 14]! += spot.back;
    this.resend(spot);
  }

  /** Puts it back where it was placed, unless the draw has been filled anew since. */
  restore(spot: Spot, prop: number): void {
    const window = this.windows[spot.window];
    if (!window || window.fills !== spot.fills) return;
    const { block, index } = this.homes[prop]!;
    const matrices = window.mesh.instanceMatrix.array as Float32Array;
    const to = spot.index * 16;
    for (let i = 0; i < 16; i++) matrices[to + i] = block.matrices[index * 16 + i]!;
    matrices[to + 14]! += spot.back;
    this.resend(spot);
  }

  private resend({ window, index }: Spot): void {
    const { mesh, moved } = this.windows[window]!;
    const { updateRanges } = mesh.instanceMatrix;
    const from = index * 16;
    // One range that is kept and widened until it has been sent, so that nothing is made.
    if (!updateRanges.includes(moved)) {
      moved.start = from;
      moved.count = 16;
      updateRanges.push(moved);
    } else {
      const end = Math.max(moved.start + moved.count, from + 16);
      moved.start = Math.min(moved.start, from);
      moved.count = end - moved.start;
    }
    mesh.instanceMatrix.needsUpdate = true;
  }

  /** Copies `count` blocks in view, from the one at `start`, into the window, unless it holds them already. */
  private fill(window: Window, start: number, count: number): void {
    const { mesh } = window;
    window.first = start;
    if (count === 0) {
      window.blocks = 0;
      window.from = Number.NaN;
      mesh.count = 0;
      return;
    }
    const from = this.places[start]!;
    if (window.from === from && window.blocks === count) return;
    window.from = from;
    window.blocks = count;
    window.fills++;
    const matrices = mesh.instanceMatrix.array as Float32Array;
    const colors = mesh.instanceColor?.array as Float32Array | undefined;
    let used = 0;
    for (let i = 0; i < count; i++) {
      const k = this.backwards ? start + count - 1 - i : start + i;
      const block = this.inView[k]!;
      matrices.set(block.matrices, used * 16);
      const back = from - this.places[k]!;
      for (let j = used; j < used + block.count; j++) matrices[j * 16 + 14]! += back;
      colors?.set(block.colors!, used * 3);
      used += block.count;
    }
    mesh.count = used;
    send(mesh.instanceMatrix, used * 16);
    if (mesh.instanceColor) send(mesh.instanceColor, used * 3);
  }
}

function send(attribute: InstancedBufferAttribute, numbers: number): void {
  attribute.clearUpdateRanges();
  attribute.addUpdateRange(0, numbers);
  attribute.needsUpdate = true;
}
