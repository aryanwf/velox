import {
  InstancedInterleavedBuffer,
  InstancedMesh,
  InterleavedBufferAttribute,
  type BufferGeometry,
  type Material,
  type PerspectiveCamera,
  type Scene,
} from 'three';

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
 * so the count is exact and near objects fill the depth buffer early.
 */
export class Pool {
  readonly mesh: InstancedMesh;
  private readonly extras: InstancedInterleavedBuffer | null = null;
  private readonly capacity: number;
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
    // The probe draws the street once more, but only what is close to the car.
    let all = 0;
    this.mesh.onBeforeRender = (_renderer, _scene, camera) => {
      all = this.mesh.count;
      if ((camera as PerspectiveCamera).far <= NEAR_REACH) this.mesh.count = this.near;
    };
    this.mesh.onAfterRender = () => {
      this.mesh.count = all;
    };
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
    this.dropped = 0;
  }

  /** Adds the parts of one chunk. `chunk` counts from the one behind the player. */
  appendChunk(chunk: number, list: InstanceList, z: number): void {
    this.append(list, z);
    if (chunk < NEAR_CHUNKS) this.near = this.mesh.count;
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
