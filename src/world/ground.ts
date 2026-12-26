import { BufferAttribute, BufferGeometry, Group, Mesh, type Material } from 'three';
import { CHUNK_LENGTH, ORIGIN_STEP, ROAD } from '../core/config';
import { LAYER } from '../core/stages';
import type { GameContext, SurfaceExtension } from '../core/types';
import { around, CITY_NOISE, LAMP_LIGHT } from './glsl';

/** Short enough for the road bend to look smooth, and a divisor of the chunk length. */
const SEGMENT = 8;
const DASHES_PER_CHUNK = 7;
/** The ground carries on under the buildings and into the side streets. */
const OUTER = 60;

class Strips {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];

  /** A quad between two points of the cross-section, from z0 to z1 (z1 < z0). The left point comes first, seen from outside. */
  quad(x0: number, y0: number, x1: number, y1: number, z0: number, z1: number): void {
    const l = Math.hypot(x1 - x0, y1 - y0);
    const nx = -(y1 - y0) / l;
    const ny = (x1 - x0) / l;
    this.position.push(x0, y0, z0, x1, y1, z0, x1, y1, z1, x0, y0, z0, x1, y1, z1, x0, y0, z1);
    for (let i = 0; i < 6; i++) this.normal.push(nx, ny, 0);
  }

  run(x0: number, y0: number, x1: number, y1: number, length: number): void {
    for (let z = 0; z < length; z += SEGMENT) this.quad(x0, y0, x1, y1, -z, -z - SEGMENT);
  }

  build(): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.position), 3));
    geometry.setAttribute('normal', new BufferAttribute(new Float32Array(this.normal), 3));
    return geometry;
  }
}

const pavementExtension: SurfaceExtension = {
  key: 'city-pavement',
  patch(shader) {
    let fragment = around(
      shader.fragmentShader,
      'map_fragment',
      /* glsl */ `
      vec2 slab = vec2(abs(vNsrStraight.x) - ${ROAD.halfWidth.toFixed(1)}, mod(vNsrStraight.z, ${ORIGIN_STEP.toFixed(1)}));
      vec2 grid = slab / vec2(0.875, 1.0);
      vec2 gridWidth = fwidth(vec2(slab.x, vNsrStraight.z) / vec2(0.875, 1.0));
      vec2 joint = smoothstep(gridWidth + 0.02, vec2(0.02), 0.5 - abs(fract(grid) - 0.5));
      float near = 1.0 - smoothstep(0.1, 0.5, max(gridWidth.x, gridWidth.y));
      diffuseColor.rgb *= 0.75 + 0.4 * cityHash(floor(grid) + 0.5) * near;
      diffuseColor.rgb *= 1.0 - 0.5 * max(joint.x, joint.y) * near;
      diffuseColor.rgb *= 0.7 + 0.5 * cityNoise(vec2(vNsrStraight.x, slab.y) * vec2(0.6, 0.5));
      `,
    );
    fragment = around(
      fragment,
      'emissivemap_fragment',
      /* glsl */ `
      totalEmissiveRadiance += diffuseColor.rgb * cityLampLight(vNsrStraight, vec3(0.0, 1.0, 0.0), distance(vNsrWorld, cameraPosition));
      // Light falling out of the shop windows.
      totalEmissiveRadiance += diffuseColor.rgb * uNight * vec3(0.9, 0.55, 0.26)
        * smoothstep(1.2, 3.6, slab.x) * smoothstep(0.35, 0.75, cityNoise(vec2(slab.y * 0.25, 3.0)));`,
    );
    shader.fragmentShader = `uniform float uNight;\n${CITY_NOISE}\n${LAMP_LIGHT}\n${fragment}`;
  },
};

/** Road, markings and pavement in one piece that moves on a chunk at a time with the player. */
export function createGround(ctx: GameContext, chunks: number): (z: number) => void {
  const { surfaces, stageMaterials } = ctx;
  const length = chunks * CHUNK_LENGTH;
  const group = new Group();
  ctx.scene.add(group);

  const add = (strips: Strips, set: { flat: Material; clay?: Material; pbr: Material }) => {
    const mesh = new Mesh(strips.build(), set.pbr);
    mesh.layers.set(LAYER.GROUND);
    mesh.frustumCulled = false;
    group.add(mesh);
    stageMaterials.bind(mesh, set);
  };

  const road = new Strips();
  for (let x = -ROAD.halfWidth; x < ROAD.halfWidth; x += ROAD.halfWidth) road.run(x, 0, x + ROAD.halfWidth, 0, length);
  add(road, {
    flat: surfaces.flat(0x454f5e),
    clay: surfaces.standard({ color: 0x454c56, roughness: 0.95 }, 'none'),
    pbr: surfaces.standard({ color: 0x33363a, roughness: 0.9 }, 'road'),
  });

  const walk = new Strips();
  const { halfWidth: kerb, kerbHeight: top } = ROAD;
  walk.run(-OUTER, top, -kerb - 0.02, top, length);
  walk.run(-kerb - 0.02, top, -kerb, 0, length);
  walk.run(kerb, 0, kerb + 0.02, top, length);
  walk.run(kerb + 0.02, top, OUTER, top, length);
  add(walk, {
    flat: surfaces.flat(0x6b7288),
    clay: surfaces.standard({ color: 0x6a7078, roughness: 0.95 }, 'none'),
    pbr: surfaces.standard({ color: 0x4b4c4d, roughness: 0.85 }, 'surface', pavementExtension),
  });

  const white = new Strips();
  const y = 0.008;
  const pitch = CHUNK_LENGTH / DASHES_PER_CHUNK;
  for (const x of [-ROAD.laneWidth / 2, ROAD.laneWidth / 2]) {
    for (let z = pitch * 0.3; z < length; z += pitch) white.quad(x - 0.07, y, x + 0.07, y, -z, -z - 3);
  }
  const edge = 1.5 * ROAD.laneWidth;
  for (const x of [-edge, edge]) white.run(x - 0.06, y, x + 0.06, y, length);
  add(white, {
    flat: surfaces.flat(0xf2f2ec),
    pbr: surfaces.standard({ color: 0x9c9c95, roughness: 0.7 }, 'road'),
  });

  const yellow = new Strips();
  for (const x of [-edge - 0.24, edge + 0.24]) yellow.run(x - 0.04, y, x + 0.04, y, length);
  add(yellow, {
    flat: surfaces.flat(0xd9a63a),
    pbr: surfaces.standard({ color: 0x9a7424, roughness: 0.7 }, 'road'),
  });

  return (z) => {
    group.position.z = z;
  };
}
