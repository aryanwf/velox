import {
  BoxGeometry,
  Color,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  PlaneGeometry,
  Quaternion,
  Vector3,
  type BufferGeometry,
  type Material,
} from 'three';
import { CHUNK_LENGTH, ROAD } from '../core/config';
import type { LightEmitter } from '../core/lights';
import type { Rng } from '../core/rng';
import { LAYER } from '../core/stages';
import type { GameContext } from '../core/types';
import { asphaltTexture, brickTexture } from './textures';

const PLOTS = 4;
const PLOT_LENGTH = CHUNK_LENGTH / PLOTS;
const LAMP_SPACING = 32;
const MAX_WINDOWS = 2400;
const MAX_SIGNS = 8;
const MAX_DASHES = 32;

const FLAT_WALLS = [0xb0413a, 0xd98a2f, 0x1f7f86, 0x3558a5];
const WALLS = [0x6b4a40, 0x5a5552, 0x4a5157, 0x6e5a48];
/** Half cream, then amber, red and cyan, following the art bible's colour share. */
const NEON = [0xfff0d0, 0xffe6bc, 0xfff4dc, 0xffb040, 0xff4030, 0x58d8f0];

const UP = new Vector3(0, 1, 0);
const FACE_NONE = new Quaternion();
const FACE_LEFT = new Quaternion().setFromAxisAngle(UP, -Math.PI / 2);
const FACE_RIGHT = new Quaternion().setFromAxisAngle(UP, Math.PI / 2);

/** Geometry and materials shared by every chunk. */
export function createWorldAssets(ctx: GameContext) {
  const { surfaces } = ctx;
  const rng = ctx.rng.fork('world-textures');
  const brick = brickTexture(rng);
  brick.repeat.set(4, 8);
  const asphalt = asphaltTexture(rng);
  asphalt.repeat.set(4, 16);

  const box = new BoxGeometry(1, 1, 1);
  const quad = new PlaneGeometry(1, 1);
  const ground = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);

  return {
    box,
    quad,
    ground,
    road: {
      flat: surfaces.flat(0x454f5e),
      clay: surfaces.standard({ color: 0x4a4f55, roughness: 0.95 }, 'none'),
      pbr: surfaces.standard({ color: 0x3a3d40, roughness: 0.9, map: asphalt }, 'road'),
    },
    paint: {
      flat: surfaces.flat(0xf2f2ec),
      pbr: surfaces.standard({ color: 0xb8b8b0, roughness: 0.7 }, 'road'),
    },
    sidewalk: {
      flat: surfaces.flat(0x6b7288),
      pbr: surfaces.standard({ color: 0x55585c, roughness: 0.85 }),
    },
    wallFlat: surfaces.flat(0xffffff),
    wall: {
      clay: surfaces.standard({ color: 0xffffff, roughness: 0.95 }, 'none'),
      pbr: surfaces.standard({ color: 0xffffff, roughness: 0.9, map: brick }),
    },
    windowFlat: surfaces.flat(0xf2c868),
    window: surfaces.standard({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 0.9, roughness: 0.3 }, 'none'),
    sign: surfaces.standard({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 1.8, roughness: 0.5 }, 'none'),
    metal: surfaces.standard({ color: 0x2c3034, roughness: 0.6, metalness: 0.5 }),
    lampHead: surfaces.standard({ color: 0x000000, emissive: 0xffe4b8, emissiveIntensity: 8 }, 'none'),
  };
}

type Assets = ReturnType<typeof createWorldAssets>;

/** One CHUNK_LENGTH stretch of street. Buffers are allocated once and refilled by populate(). */
export class Chunk {
  readonly group = new Group();
  index = Number.NaN;

  private readonly wallsFlat: InstancedMesh;
  private readonly walls: InstancedMesh;
  private readonly windowsFlat: InstancedMesh;
  private readonly windows: InstancedMesh;
  private readonly signs: InstancedMesh;
  private readonly emitters: { light: LightEmitter; localZ: number }[] = [];
  private readonly matrix = new Matrix4();
  private readonly position = new Vector3();
  private readonly scale = new Vector3();
  private readonly color = new Color();

  constructor(
    private readonly ctx: GameContext,
    private readonly assets: Assets,
  ) {
    const { stageMaterials, scene } = ctx;
    const centre = -CHUNK_LENGTH / 2;

    const road = this.mesh(assets.ground, assets.road.pbr, LAYER.GROUND);
    road.scale.set(ROAD.halfWidth * 2, 1, CHUNK_LENGTH);
    road.position.z = centre;
    stageMaterials.bind(road, assets.road);

    // Runs under the buildings, whose fronts are set back by varying amounts.
    const walkWidth = ROAD.sidewalkWidth + 2;
    for (const side of [-1, 1]) {
      const walk = this.mesh(assets.box, assets.sidewalk.pbr, LAYER.GROUND);
      walk.scale.set(walkWidth, ROAD.kerbHeight, CHUNK_LENGTH);
      walk.position.set(side * (ROAD.halfWidth + walkWidth / 2), ROAD.kerbHeight / 2, centre);
      stageMaterials.bind(walk, assets.sidewalk);
    }

    const paint = this.instanced(assets.ground, assets.paint.pbr, MAX_DASHES, LAYER.GROUND);
    stageMaterials.bind(paint, assets.paint);
    let dashes = 0;
    const pitch = CHUNK_LENGTH / 7;
    for (const x of [-ROAD.laneWidth / 2, ROAD.laneWidth / 2]) {
      for (let i = 0; i < 7; i++) this.put(paint, dashes++, x, 0.01, -(i + 0.5) * pitch, 0.14, 1, 3, FACE_NONE);
    }
    for (const x of [-1.5 * ROAD.laneWidth, 1.5 * ROAD.laneWidth]) {
      this.put(paint, dashes++, x, 0.01, centre, 0.14, 1, CHUNK_LENGTH, FACE_NONE);
    }
    this.commit(paint, dashes);

    this.wallsFlat = this.instanced(assets.box, assets.wallFlat, PLOTS * 2, LAYER.FLAT);
    this.walls = this.instanced(assets.box, assets.wall.pbr, PLOTS * 2, LAYER.DETAIL);
    stageMaterials.bind(this.walls, assets.wall);
    this.windowsFlat = this.instanced(assets.quad, assets.windowFlat, MAX_WINDOWS, LAYER.FLAT);
    this.windows = this.instanced(assets.quad, assets.window, MAX_WINDOWS, LAYER.DETAIL);
    this.signs = this.instanced(assets.box, assets.sign, MAX_SIGNS, LAYER.DETAIL);
    this.wallsFlat.instanceMatrix = this.walls.instanceMatrix;
    this.windowsFlat.instanceMatrix = this.windows.instanceMatrix;

    this.addLamps();
    scene.add(this.group);
  }

  /** Everything here must depend on `index` and the seed alone, so a chunk looks the same when revisited. */
  populate(index: number, rng: Rng): void {
    this.index = index;
    const density = this.ctx.quality.propDensity;
    let wall = 0;
    let win = 0;
    let sign = 0;
    for (const side of [-1, 1]) {
      const facing = side < 0 ? FACE_RIGHT : FACE_LEFT;
      for (let plot = 0; plot < PLOTS; plot++) {
        const floors = 5 + rng.int(12);
        const height = 5 + floors * 3.4;
        const width = PLOT_LENGTH - rng.range(0.2, 1.5);
        const depth = 14;
        const front = side * (ROAD.buildingLine + rng.range(0, 1.2));
        const z = -(plot + 0.5) * PLOT_LENGTH;
        this.put(this.walls, wall, front + side * depth * 0.5, height / 2, z, depth, height, width, FACE_NONE);
        this.wallsFlat.setColorAt(wall, this.color.set(rng.pick(FLAT_WALLS)));
        this.walls.setColorAt(wall, this.color.set(rng.pick(WALLS)));
        wall++;

        for (let floor = 0; floor < floors; floor++) {
          const y = 6 + floor * 3.4;
          for (let c = 0; c < 5 && win < MAX_WINDOWS; c++) {
            const wz = z + ((c + 0.5) / 5 - 0.5) * width;
            this.put(this.windows, win, front - side * 0.03, y, wz, width / 7, 1.9, 1, facing);
            const lit = rng.chance(0.22);
            this.color.set(lit ? rng.pick([0xffc37a, 0xffe2b0, 0xbfd8ff]) : 0x0c1014);
            if (lit) this.color.multiplyScalar(rng.range(0.4, 1));
            this.windows.setColorAt(win++, this.color);
          }
          for (let c = 0; c < 4 && win < MAX_WINDOWS; c++) {
            const wx = front + side * ((c + 0.5) / 4) * depth;
            this.put(this.windows, win, wx, y, z + width / 2 + 0.03, 2.2, 1.9, 1, FACE_NONE);
            this.windows.setColorAt(win++, this.color.set(rng.chance(0.15) ? 0xffc37a : 0x0c1014));
          }
        }

        if (rng.chance(0.8 * density) && sign < MAX_SIGNS) {
          const h = rng.range(3, 7);
          this.put(this.signs, sign, front - side * 0.9, 6 + h / 2, z + rng.range(-5, 5), 1.4, h, 0.25, FACE_NONE);
          this.signs.setColorAt(sign++, this.color.set(rng.pick(NEON)));
        }
      }
    }
    this.commit(this.walls, wall);
    this.commit(this.wallsFlat, wall);
    this.commit(this.windows, win);
    this.commit(this.windowsFlat, win);
    this.commit(this.signs, sign);
  }

  /** Called every frame, which also covers origin shifts. */
  place(z: number): void {
    this.group.position.z = z;
    for (const { light, localZ } of this.emitters) light.position.z = z + localZ;
  }

  private addLamps(): void {
    const { box, metal, lampHead } = this.assets;
    const perSide = CHUNK_LENGTH / LAMP_SPACING;
    const posts = this.instanced(box, metal, perSide * 4, LAYER.DETAIL);
    const heads = this.instanced(box, lampHead, perSide * 2, LAYER.DETAIL);
    let post = 0;
    let head = 0;
    for (const side of [-1, 1]) {
      for (let i = 0; i < perSide; i++) {
        const z = -(i + (side < 0 ? 0.25 : 0.75)) * LAMP_SPACING;
        const x = side * (ROAD.halfWidth + 0.6);
        this.put(posts, post++, x, 4, z, 0.16, 8, 0.16, FACE_NONE);
        this.put(posts, post++, x - side * 1.2, 7.95, z, 2.5, 0.1, 0.12, FACE_NONE);
        this.put(heads, head++, x - side * 2.3, 7.85, z, 0.7, 0.08, 0.3, FACE_NONE);
        this.emitters.push({
          localZ: z,
          light: this.ctx.lights.add({
            kind: 'lamp',
            position: new Vector3(x - side * 2.3, 7.7, 0),
            color: new Color(0xffd6a0),
            intensity: 300,
            range: 40,
            volumetric: 1,
            priority: 1,
            enabled: true,
          }),
        });
      }
    }
    this.commit(posts, post);
    this.commit(heads, head);
  }

  private mesh(geometry: BufferGeometry, material: Material, layer: number): Mesh {
    const mesh = new Mesh(geometry, material);
    mesh.layers.set(layer);
    this.group.add(mesh);
    return mesh;
  }

  private instanced(geometry: BufferGeometry, material: Material, max: number, layer: number): InstancedMesh {
    const mesh = new InstancedMesh(geometry, material, max);
    mesh.layers.set(layer);
    this.group.add(mesh);
    return mesh;
  }

  private put(
    mesh: InstancedMesh,
    i: number,
    x: number,
    y: number,
    z: number,
    sx: number,
    sy: number,
    sz: number,
    rotation: Quaternion,
  ): void {
    this.matrix.compose(this.position.set(x, y, z), rotation, this.scale.set(sx, sy, sz));
    mesh.setMatrixAt(i, this.matrix);
  }

  private commit(mesh: InstancedMesh, count: number): void {
    mesh.count = count;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }
}
