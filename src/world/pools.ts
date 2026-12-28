import {
  InstancedInterleavedBuffer,
  InstancedMesh,
  InterleavedBufferAttribute,
  type Box3,
  type BufferGeometry,
  type Camera,
  type Material,
  type PerspectiveCamera,
  type Scene,
} from 'three';
import { drawUpToSeen, StreetBox, type RoadView } from '../core/inView';

const MATRIX = 16;

/** Chunks, counted from the one behind the player, that the camera of the street probe can reach (160 m). */
const NEAR_CHUNKS = 5;
/** Cameras that see no further than this many metres get the near chunks only. */
const NEAR_REACH = 200;

/** Instances of one part in one chunk, as plain numbers: a 4x4 matrix, then `extra` floats. z is chunk-local. */
export class InstanceList {
  readonly stride: number;
  data: Float32Array;
  count = 0;

  constructor(
    readonly extra: number,
    capacity = 16,
  ) {
    this.stride = MATRIX + extra;
    this.data = new Float32Array(this.stride * capacity);
  }

  clear(): void {
    this.count = 0;
  }

  /** Writes the matrix and returns the offset of the extra floats. */
  add(x: number, y: number, z: number, sx: number, sy: number, sz: number, yaw = 0): number {
    let o = this.count * this.stride;
    if (o + this.stride > this.data.length) {
      const grown = new Float32Array(this.data.length * 2);
      grown.set(this.data);
      this.data = grown;
    }
    const c = yaw === 0 ? 1 : Math.cos(yaw);
    const s = yaw === 0 ? 0 : Math.sin(yaw);
    const d = this.data;
    d[o++] = c * sx; d[o++] = 0; d[o++] = -s * sx; d[o++] = 0;
    d[o++] = 0; d[o++] = sy; d[o++] = 0; d[o++] = 0;
    d[o++] = s * sz; d[o++] = 0; d[o++] = c * sz; d[o++] = 0;
    d[o++] = x; d[o++] = y; d[o++] = z; d[o++] = 1;
    this.count++;
    return o;
  }
}

/**
 * One draw call for one part over the whole street. The chunks in reach are packed nearest first,
 * so the count is exact and near objects fill the depth buffer early, and each pass can stop after
 * the last chunk that its camera sees.
 */
export class Pool {
  readonly mesh: InstancedMesh;
  private readonly extras: InstancedInterleavedBuffer | null = null;
  private readonly capacity: number;
  /** Of each chunk that was appended: where its instances end, and a box around them. */
  private readonly ends: number[] = [];
  private readonly boxes: StreetBox[] = [];
  private chunks = 0;
  dropped = 0;

  constructor(
    scene: Scene,
    geometry: BufferGeometry,
    material: Material,
    layer: number,
    perChunk: number,
    /** How many chunks ahead this part is drawn. */
    readonly reach: number,
    attributes: readonly string[],
    /** Null where the shader moves the part about, so that all of it is always drawn. */
    private readonly view: RoadView | null = null,
  ) {
    this.capacity = perChunk * reach;
    if (attributes.length > 0) {
      this.extras = new InstancedInterleavedBuffer(new Float32Array(this.capacity * attributes.length * 4), attributes.length * 4);
      attributes.forEach((name, i) => geometry.setAttribute(name, new InterleavedBufferAttribute(this.extras!, 4, i * 4)));
    }
    this.mesh = new InstancedMesh(geometry, material, this.capacity);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.layers.set(layer);
    this.mesh.count = 0;
    this.mesh.visible = false;
    if (view) {
      geometry.computeBoundingBox();
      for (let i = 0; i < reach; i++) this.boxes.push(new StreetBox());
    }
    drawUpToSeen(this.mesh, (camera, count) => this.seen(camera, count));
    scene.add(this.mesh);
  }

  /** Distance along the road that the instances are measured from. */
  private base = 0;
  /** Instances in the near chunks. They come first. */
  private near = 0;

  /** Puts the whole pool in its place. Cheap, so an origin shift needs no upload. */
  place(z: number): void {
    this.mesh.position.z = z;
    this.mesh.updateMatrix();
  }

  /** z of the pool for the distance its instances start from. */
  placeFor(toZ: (s: number) => number): void {
    this.place(toZ(this.base));
  }

  begin(base: number): void {
    this.base = base;
    this.mesh.count = 0;
    this.near = 0;
    this.chunks = 0;
    this.dropped = 0;
  }

  /** Adds the parts of one chunk. `chunk` counts from the one behind the player. */
  appendChunk(chunk: number, list: InstanceList, z: number): void {
    const from = this.mesh.count;
    this.append(list, z);
    if (chunk < NEAR_CHUNKS) this.near = this.mesh.count;
    if (this.view && this.mesh.count > from) this.bound(from);
  }

  /** Notes the chunk that begins at instance `from`, and puts a box around it. */
  private bound(from: number): void {
    const box = this.boxes[this.chunks]!;
    box.clear();
    const { min, max } = this.mesh.geometry.boundingBox as Box3;
    // Middle and half size of the shape.
    const cx = (min.x + max.x) / 2;
    const cy = (min.y + max.y) / 2;
    const cz = (min.z + max.z) / 2;
    const hx = (max.x - min.x) / 2;
    const hy = (max.y - min.y) / 2;
    const hz = (max.z - min.z) / 2;
    // The road turns some things as a whole about their origin, so they stick out of a box laid along it.
    const turns = (this.mesh.material as Material).userData['placement'] !== 'road';
    const m = this.mesh.instanceMatrix.array;
    for (let o = from * MATRIX; o < this.mesh.count * MATRIX; o += MATRIX) {
      const x = m[o]! * cx + m[o + 4]! * cy + m[o + 8]! * cz + m[o + 12]!;
      const y = m[o + 1]! * cx + m[o + 5]! * cy + m[o + 9]! * cz + m[o + 13]!;
      const z = m[o + 2]! * cx + m[o + 6]! * cy + m[o + 10]! * cz + m[o + 14]!;
      const w = Math.abs(m[o]!) * hx + Math.abs(m[o + 4]!) * hy + Math.abs(m[o + 8]!) * hz;
      const h = Math.abs(m[o + 1]!) * hx + Math.abs(m[o + 5]!) * hy + Math.abs(m[o + 9]!) * hz;
      const d = Math.abs(m[o + 2]!) * hx + Math.abs(m[o + 6]!) * hy + Math.abs(m[o + 10]!) * hz;
      const ox = m[o + 12]!;
      const oz = m[o + 14]!;
      // Not Math.hypot, which leaves garbage behind.
      const tx = Math.abs(x - ox) + w;
      const tz = Math.abs(z - oz) + d;
      const turned = turns ? Math.sqrt(tx * tx + tz * tz) : 0;
      // The origin belongs in the box: it is what the road turns the thing about.
      box.add(Math.min(x - w, ox), y - h, Math.min(z - d, oz), Math.max(x + w, ox), y + h, Math.max(z + d, oz), turned);
    }
    this.ends[this.chunks++] = this.mesh.count;
  }

  /** How many of the first `count` instances a camera gets: up to the end of the last chunk that it sees. */
  private seen(camera: Camera, count: number): number {
    // The probe draws the street once more, but only what is close to the car. Shadow cameras are not one of its.
    const { isPerspectiveCamera, far } = camera as PerspectiveCamera;
    const most = isPerspectiveCamera && far <= NEAR_REACH ? Math.min(count, this.near) : count;
    const { view, ends, boxes } = this;
    if (!view) return most;
    view.lookOnMap(camera);
    for (let i = this.chunks - 1; i >= 0; i--) {
      const from = i > 0 ? ends[i - 1]! : 0;
      if (from < most && view.sees(boxes[i]!, this.base)) return Math.min(ends[i]!, most);
    }
    return 0;
  }

  private append(list: InstanceList, z: number): void {
    const matrices = this.mesh.instanceMatrix.array;
    const { data, stride, extra } = list;
    let n = this.mesh.count;
    for (let i = 0; i < list.count; i++, n++) {
      if (n >= this.capacity) {
        this.dropped += list.count - i;
        break;
      }
      const from = i * stride;
      const to = n * MATRIX;
      for (let k = 0; k < MATRIX; k++) matrices[to + k] = data[from + k] as number;
      matrices[to + 14] = (data[from + 14] as number) + z;
      if (this.extras) {
        const extras = this.extras.array;
        for (let k = 0; k < extra; k++) extras[n * extra + k] = data[from + MATRIX + k] as number;
      }
    }
    this.mesh.count = n;
  }

  commit(): void {
    const { instanceMatrix, count } = this.mesh;
    // An empty part would still cost its state changes in every pass.
    this.mesh.visible = count > 0;
    if (count === 0) return;
    instanceMatrix.clearUpdateRanges();
    instanceMatrix.addUpdateRange(0, count * MATRIX);
    instanceMatrix.needsUpdate = true;
    if (this.extras) {
      this.extras.clearUpdateRanges();
      this.extras.addUpdateRange(0, count * this.extras.stride);
      this.extras.needsUpdate = true;
    }
  }
}
