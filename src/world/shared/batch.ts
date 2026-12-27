import { Color, InstancedBufferAttribute, InstancedMesh, Matrix4, type BufferGeometry, type Material, type Mesh } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { LAYER } from '../../core/stages';
import type { GameContext } from '../../core/types';

/** The geometry of every mesh in these files, by node name. */
export async function loadGeometry(urls: readonly string[]): Promise<Map<string, BufferGeometry>> {
  const loader = new GLTFLoader();
  const nodes = new Map<string, BufferGeometry>();
  await Promise.all(urls.map(async (url) => {
    const { scene } = await loader.loadAsync(url);
    scene.traverse((object) => {
      if ((object as Mesh).isMesh) nodes.set(object.name, (object as Mesh).geometry);
    });
  }));
  return nodes;
}

/** One thing standing beside the road, for the whole route. */
export interface Placed {
  readonly s: number;
  readonly x: number;
  /** Metres above the road at the same s. */
  readonly y: number;
  readonly yaw: number;
  readonly scale: number;
  readonly tint: Color;
}

const AT = new Matrix4();

/** An instanced mesh that is filled again whenever the player has moved on a little. */
export class Batch {
  readonly mesh: InstancedMesh;
  private filled = 0;

  constructor(ctx: GameContext, geometry: BufferGeometry, material: Material, max: number, layer: number, depth?: Mesh['customDepthMaterial']) {
    this.mesh = new InstancedMesh(geometry, material, max);
    this.mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(max * 3).fill(1), 3);
    this.mesh.frustumCulled = false;
    this.mesh.layers.set(layer);
    this.mesh.receiveShadow = layer !== LAYER.SHADOW_ONLY;
    this.mesh.castShadow = layer === LAYER.SHADOW_ONLY;
    if (depth) this.mesh.customDepthMaterial = depth;
    ctx.scene.add(this.mesh);
  }

  begin(): void {
    this.filled = 0;
  }

  add(item: Placed, z: number, turn = true): number {
    const i = this.filled;
    if (i >= this.mesh.instanceMatrix.count) return -1;
    this.filled++;
    const c = (turn ? Math.cos(item.yaw) : 1) * item.scale;
    const n = (turn ? Math.sin(item.yaw) : 0) * item.scale;
    AT.set(c, 0, n, item.x, 0, item.scale, 0, item.y, -n, 0, c, z, 0, 0, 0, 1);
    AT.toArray(this.mesh.instanceMatrix.array, i * 16);
    item.tint.toArray(this.mesh.instanceColor!.array, i * 3);
    return i;
  }

  commit(): void {
    this.mesh.count = this.filled;
    this.mesh.visible = this.filled > 0;
    for (const a of [this.mesh.instanceMatrix, this.mesh.instanceColor!]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.filled * a.itemSize);
      a.needsUpdate = true;
    }
  }
}
