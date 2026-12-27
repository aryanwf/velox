import { BufferAttribute, BufferGeometry, Group, Mesh, type Material } from 'three';
import { CHUNK_LENGTH, ORIGIN_STEP, ROAD } from '../core/config';
import { LAYER } from '../core/stages';
import type { GameContext, SurfaceExtension } from '../core/types';
import { around, bindZones, CITY_DRY, CITY_NOISE, LAMP_LIGHT } from './glsl';
import { DASH } from './layout';
import { roadExtension, type createRaceLine } from './road';
import type { SurfaceTextures } from './surfaceTextures';

/** Short enough for the road bend to look smooth, and a divisor of the chunk length. */
const SEGMENT = 2;
/** The ground carries on under the buildings and into the side streets. */
const OUTER = 60;
const INNER = 26;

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

const pavementExtension = (textures: SurfaceTextures): SurfaceExtension => ({
  key: 'city-pavement',
  patch(shader) {
    bindZones(shader);
    shader.uniforms['uPavementAlbedo'] = { value: textures.pavementAlbedo };
    shader.uniforms['uPavementDetail'] = { value: textures.pavementDetail };
    let fragment = around(
      shader.fragmentShader,
      'map_fragment',
      /* glsl */ `
      vec2 slab = vec2(abs(vNsrStraight.x) - ${ROAD.halfWidth.toFixed(1)}, mod(vNsrStraight.z, ${ORIGIN_STEP.toFixed(1)}));
      // The elevated road has nothing beside it but its own edge.
      bool onDeck = cityInside(uDeck, vNsrStraight.z);
      if (onDeck && slab.x > 1.1) discard;
      vec4 slabDetail = texture2D(uPavementDetail, vNsrStraight.zx / 2.0);
      diffuseColor.rgb = texture2D(uPavementAlbedo, vNsrStraight.zx / 2.0).rgb;
      // Granite kerb stones, 4 m long: shorter ones flicker backwards at speed.
      float kerbStone = 1.0 - smoothstep(0.28, 0.3, slab.x);
      float kerbJoint = smoothstep(0.03, 0.01, abs(fract(slab.y / 4.0) - 0.5) * 4.0) * (1.0 - smoothstep(0.1, 0.4, fwidth(vNsrStraight.z)));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.19, 0.185, 0.175) * (0.75 + 0.5 * cityHash(vec2(floor(slab.y / 4.0 + 0.5), 2.0))) * (1.0 - 0.6 * kerbJoint), kerbStone);
      // Warning paint on the kerb in one stretch of four.
      float kerbPainted = kerbStone * step(0.75, cityHash(vec2(mod(floor(slab.y / 32.0), 32.0), sign(vNsrStraight.x) + 5.0)));
      float kerbBand = smoothstep(-0.02, 0.02, (abs(fract(slab.y / 4.0) - 0.5) - 0.25) * 4.0);
      float kerbWear = smoothstep(0.25, 0.6, cityNoise(vec2(vNsrStraight.x, slab.y) * vec2(9.0, 5.0)));
      diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.36, 0.2, 0.03), vec3(0.03), kerbBand), kerbPainted * kerbWear);
      // Grime: large stains, gum near the kerb, a dark line where the walls start.
      diffuseColor.rgb *= 0.55 + 0.75 * cityNoise(vec2(vNsrStraight.x, slab.y) * vec2(0.6, 0.5));
      diffuseColor.rgb *= 0.8 + 0.3 * cityNoise(vec2(vNsrStraight.x, slab.y) * vec2(3.0, 2.0));
      diffuseColor.rgb *= 1.0 - 0.45 * smoothstep(2.9, 3.7, slab.x);
      // Dry slabs are paler, each in its own shade.
      vec2 slabOne = floor(vec2(vNsrStraight.x, slab.y) * 2.0);
      diffuseColor.rgb *= 1.0 + ${CITY_DRY} * (0.3 + 0.24 * (cityHash(slabOne) - 0.5) * (1.0 - smoothstep(0.1, 0.5, fwidth(vNsrStraight.z))));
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
    fragment = around(fragment, 'metalnessmap_fragment', '', 'roughnessFactor *= slabDetail.b;');
    fragment = around(
      fragment,
      'normal_fragment_maps',
      '',
      `if (vNsrStraight.y > ${(ROAD.kerbHeight - 0.01).toFixed(2)}) {
        vec2 slabSlope = (slabDetail.rg * 2.0 - 1.0) * (1.0 - kerbStone);
        normal = normalize((viewMatrix * vec4(nsrAlongRoad(vec3(slabSlope.y, 1.0, slabSlope.x)), 0.0)).xyz);
      }`,
    );
    shader.fragmentShader = `uniform float uNight;\nuniform sampler2D uPavementAlbedo;\nuniform sampler2D uPavementDetail;\n${CITY_NOISE}\n${LAMP_LIGHT}\n${fragment}`;
  },
});

/** Road, markings and pavement in one piece that moves on a chunk at a time with the player. */
export function createGround(ctx: GameContext, chunks: number, textures: SurfaceTextures, line: ReturnType<typeof createRaceLine>): (z: number) => void {
  const { surfaces, stageMaterials } = ctx;
  const length = chunks * CHUNK_LENGTH;
  const group = new Group();
  ctx.scene.add(group);

  const add = (strips: Strips, set: { flat: Material; clay?: Material; pbr: Material }, early = false) => {
    const mesh = new Mesh(strips.build(), set.pbr);
    if (early) {
      mesh.layers.set(LAYER.FLAT);
      mesh.layers.enable(LAYER.STAGE1);
    } else mesh.layers.set(LAYER.GROUND);
    mesh.frustumCulled = false;
    group.add(mesh);
    stageMaterials.bind(mesh, set);
  };

  const road = new Strips();
  for (let x = -ROAD.halfWidth; x < ROAD.halfWidth; x += ROAD.halfWidth) road.run(x, 0, x + ROAD.halfWidth, 0, length);
  add(road, {
    flat: surfaces.flat(0x454f5e),
    clay: surfaces.standard({ color: 0x454c56, roughness: 0.95 }, 'none'),
    pbr: surfaces.standard({ roughness: 1 }, 'road', roadExtension(textures, line)),
  });

  const walk = new Strips();
  const { halfWidth: kerb, kerbHeight: top } = ROAD;
  // Behind the buildings it falls away, so that it never covers another part of the track.
  walk.run(-OUTER, -1.5, -INNER, top, length);
  walk.run(-INNER, top, -kerb - 0.02, top, length);
  walk.run(-kerb - 0.02, top, -kerb, 0, length);
  walk.run(kerb, 0, kerb + 0.02, top, length);
  walk.run(kerb + 0.02, top, INNER, top, length);
  walk.run(INNER, top, OUTER, -1.5, length);
  add(walk, {
    flat: surfaces.flat(0x6b7288),
    clay: surfaces.standard({ color: 0x6a7078, roughness: 0.95 }, 'none'),
    pbr: surfaces.standard({ roughness: 1 }, 'surface', pavementExtension(textures)),
  });

  // Stages 0 and 1 only. From stage 2 the road shader paints its own worn lines.
  const white = new Strips();
  const y = 0.008;
  for (const x of [-ROAD.laneWidth / 2, ROAD.laneWidth / 2]) {
    for (let z = DASH.start; z < length; z += DASH.pitch) white.quad(x - 0.07, y, x + 0.07, y, -z, -z - DASH.length);
  }
  const edge = 1.5 * ROAD.laneWidth;
  for (const x of [-edge, edge]) white.run(x - 0.06, y, x + 0.06, y, length);
  add(white, {
    flat: surfaces.flat(0xf2f2ec),
    pbr: surfaces.standard({ color: 0x9c9c95, roughness: 0.9 }, 'none'),
  }, true);

  const yellow = new Strips();
  for (const x of [-edge - 0.24, edge + 0.24]) yellow.run(x - 0.04, y, x + 0.04, y, length);
  add(yellow, {
    flat: surfaces.flat(0xd9a63a),
    pbr: surfaces.standard({ color: 0x9a7424, roughness: 0.9 }, 'none'),
  }, true);

  return (z) => {
    group.position.z = z;
  };
}
