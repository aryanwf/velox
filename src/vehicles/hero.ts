import { BoxGeometry, BufferGeometry, Color, CylinderGeometry, Group, Mesh, TextureLoader, Vector3, type Material, type Object3D, type Texture } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { LightEmitter } from '../core/lights';
import { LAYER } from '../core/stages';
import type { AttachPoint, GameContext, PlayerState } from '../core/types';
import { defaultVehicleConfig, type PartSlot, type VehicleConfig } from '../core/vehicleConfig';
import { HERO_ATTACH, HERO_SPEC } from '../core/vehicleSpecs';
import modelUrl from './assets/hero.glb?url';
import masksUrl from './assets/hero-masks.webp?url';
import normalUrl from './assets/hero-normal.webp?url';
import { createDecalAtlas } from './heroDecals';
import { createHeroMaterials } from './heroMaterial';

// Loaded before createVehicles runs, so a frozen screenshot never misses the car.
const textures = new TextureLoader();
const [model, masks, normals] = await Promise.all([
  new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(modelUrl),
  textures.loadAsync(masksUrl),
  textures.loadAsync(normalUrl),
]);
for (const map of [masks, normals] as Texture[]) {
  map.flipY = false;
  map.anisotropy = 4;
}

const box = (w: number, h: number, l: number, x: number, y: number, z: number) => new BoxGeometry(w, h, l).translate(x, y, z);
const merge = (parts: BufferGeometry[]) => mergeGeometries(parts) as BufferGeometry;
const disc = (radius: number, depth: number) => new CylinderGeometry(radius, radius, depth, 20);

/** Box whose top is narrower than its base: `inset` on the sides, `front` and `back` along z. */
function wedge(w: number, h: number, l: number, inset: number, front: number, back: number): BufferGeometry {
  const g = new BoxGeometry(w, h, l);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    if (p.getY(i) < 0) continue;
    p.setX(i, p.getX(i) - Math.sign(p.getX(i)) * inset);
    p.setZ(i, p.getZ(i) + (p.getZ(i) < 0 ? front : -back));
  }
  g.computeVertexNormals();
  return g;
}

export interface Hero {
  readonly group: Group;
  readonly config: VehicleConfig;
  applyConfig(config: VehicleConfig): void;
  attachPoint(name: AttachPoint, out: Vector3): Vector3;
  update(player: PlayerState, x: number, z: number, yaw: number): void;
}

/** The deliberately plain cars of stage 0 and stage 1. */
function addSimpleCars(ctx: GameContext, group: Group): void {
  const { surfaces } = ctx;
  const add = (layer: number, material: Material, ...parts: BufferGeometry[]) => {
    const mesh = new Mesh(merge(parts), material);
    mesh.layers.set(layer);
    group.add(mesh);
  };
  const { pods, thrusters } = HERO_SPEC;
  const jets = (r: number, depth: number, dz: number) => thrusters.map(([x, y, z]) => disc(r, depth).rotateX(Math.PI / 2).translate(x, y, z + dz));

  const lower = box(1.96, 0.36, 4.4, 0, 0.7, 0);
  add(LAYER.FLAT, surfaces.flat(0xfcde36), lower, wedge(1.96, 0.24, 4.4, 0.34, 1.2, 0.7).translate(0, 1, 0));
  add(LAYER.FLAT, surfaces.flat(0x8cc9dc), wedge(0.98, 0.4, 2, 0.16, 0.6, 0.35).translate(0, 1.3, -0.1));
  add(LAYER.FLAT, surfaces.flat(0x5d5a66), box(0.62, 0.02, 0.4, 0, 1.13, 1.15), box(0.02, 0.6, 0.02, -0.62, 1.35, 1));
  add(LAYER.FLAT, surfaces.flat(0x8f1212), box(1.86, 0.1, 0.03, 0, 0.74, 2.2));
  add(LAYER.FLAT, surfaces.flat(0xc9ced6), ...pods.map(([x, y, z]) => disc(0.28, 0.2).translate(x, y, z)), ...jets(0.19, 0.3, -0.1));
  add(LAYER.FLAT, surfaces.flat(0x9ff0ee), ...jets(0.14, 0.02, 0.06));

  const clay = (color: number) => surfaces.standard({ color, roughness: 0.75, flatShading: true });
  add(
    LAYER.STAGE1, clay(0xe0a81c),
    box(1.9, 0.34, 4.4, 0, 0.7, 0), wedge(1.9, 0.26, 4.4, 0.3, 1.2, 0.55).translate(0, 1, 0),
    box(2.06, 0.05, 0.36, 0, 1.24, 2), box(0.05, 0.16, 0.42, -1.03, 1.24, 2), box(0.05, 0.16, 0.42, 1.03, 1.24, 2),
    ...[-1, 1].flatMap((s) => [box(0.24, 0.3, 1, s * 0.93, 0.76, 1.6), box(0.24, 0.3, 1, s * 0.93, 0.76, -1.6)]),
  );
  add(LAYER.STAGE1, clay(0x2f5058), wedge(0.98, 0.42, 2, 0.17, 0.6, 0.35).translate(0, 1.31, -0.1));
  add(
    LAYER.STAGE1, clay(0x33363d),
    box(1.7, 0.2, 0.04, 0, 0.75, 2.2), box(0.62, 0.02, 0.4, 0, 1.13, 1.15), box(0.02, 0.5, 0.02, -0.62, 1.35, 1),
    box(1.5, 0.06, 0.5, 0, 0.36, 2.05), ...[-0.6, -0.36, -0.12, 0.12, 0.36, 0.6].map((x) => box(0.03, 0.16, 0.4, x, 0.28, 2.1)),
    ...[-0.6, 0.6].map((x) => box(0.05, 0.16, 0.2, x, 1.16, 2)), ...[-1, 1].map((s) => box(0.14, 0.08, 0.16, s * 0.68, 1.24, -0.7)),
  );
  add(LAYER.STAGE1, clay(0xb01c1c), box(0.34, 0.1, 0.03, -0.62, 0.76, 2.23), box(0.34, 0.1, 0.03, 0.62, 0.76, 2.23), box(0.9, 0.025, 0.03, 0, 0.76, 2.23));
  add(LAYER.STAGE1, clay(0x8b8f96), ...pods.map(([x, y, z]) => disc(0.27, 0.18).translate(x, y, z)), ...jets(0.19, 0.3, -0.1));
  add(LAYER.STAGE1, clay(0x59b8c4), ...jets(0.14, 0.02, 0.06));
}

const POD_KEYS = ['FL', 'FR', 'RL', 'RR'] as const;

/** Three models: FLAT (stage 0), STAGE1 (1) and FULL (2-6). The last is built by tools/blender/hero.py. */
export function createHero(ctx: GameContext): Hero {
  const { lights } = ctx;
  const group = new Group();
  group.name = 'hero';
  addSimpleCars(ctx, group);

  const atlas = createDecalAtlas();
  const materials = createHeroMaterials(ctx, masks, normals, atlas.texture);
  const parts = new Map<string, Object3D>();
  const pods: { pivot: Group; side: number }[] = [];
  for (const node of [...model.scene.children]) {
    if (!(node instanceof Mesh)) continue;
    const { name } = node;
    node.material = name === 'glass' ? materials.glass : name.startsWith('decal') ? materials.decals : materials.body;
    node.layers.set(LAYER.FULL);
    if (name === 'glass') node.renderOrder = 2;
    else if (name.startsWith('decal')) node.renderOrder = 1;
    const pod = /^pods_\w+_(FL|FR|RL|RR)$/.exec(name);
    if (pod) {
      // Pods tilt about their own centre.
      const pivot = new Group();
      pivot.position.fromArray(HERO_ATTACH[`pod_${pod[1] as (typeof POD_KEYS)[number]}`]);
      node.position.sub(pivot.position);
      pivot.add(node);
      group.add(pivot);
      pods.push({ pivot, side: pod[1]!.endsWith('L') ? -1 : 1 });
    } else {
      group.add(node);
    }
    parts.set(name, node);
  }

  const emitter = (color: number, intensity: number, range: number): LightEmitter =>
    lights.add({ position: new Vector3(), color: new Color(color), intensity, range, volumetric: 0, priority: 50, enabled: true });
  const thruster = emitter(0x6fe4ff, 1.2, 6);
  const tail = emitter(0xff2a14, 1, 8);
  /** Keeps the paint readable in the dark. */
  const fill = emitter(0xffe2b8, 7, 14);

  let config = defaultVehicleConfig();
  const applyConfig = (next: VehicleConfig) => {
    config = structuredClone(next);
    materials.apply(config);
    atlas.draw(config);
    tail.color.set(config.lights);
    thruster.color.set(config.glow);
    for (const [name, node] of parts) {
      const [, slot, option] = /^(?:decal_)?([a-zA-Z]+)_([a-z]+)/.exec(name) ?? [];
      if (!slot || !(slot in config.parts)) continue;
      // Until an option is modelled, the stock part stays on.
      const wanted = config.parts[slot as PartSlot];
      const exists = [...parts.keys()].some((key) => key.startsWith(`${slot}_${wanted}`));
      node.visible = option === (exists ? wanted : 'stock');
    }
  };
  applyConfig(config);

  return {
    group,
    get config() {
      return config;
    },
    applyConfig,
    attachPoint(name, out) {
      return out.fromArray(HERO_ATTACH[name]).applyEuler(group.rotation).add(group.position);
    },
    update(player, x, z, yaw) {
      const pitch = player.pitch ?? 0.012 * player.throttle - 0.03 * player.brake;
      const tilt = player.podTilt ?? 0.22 * player.steer;
      group.position.set(x, player.bob, z);
      group.rotation.set(pitch, yaw, -player.roll, 'YXZ');
      for (const { pivot } of pods) pivot.rotation.set(-0.06 * player.throttle - 0.1 * player.boost + 0.12 * player.brake, 0, -tilt);
      const { uZoneLight, uDamage } = materials.uniforms;
      uZoneLight.value[0] = 4 + 7 * player.brake;
      uZoneLight.value[2] = 5 + 5 * player.boost;
      uDamage.value = player.damage ?? 0;
      tail.intensity = 1 + 4 * player.brake;
      thruster.intensity = 1.2 + 4 * player.boost;
      thruster.position.set(x, 0.3, z + 2.7);
      tail.position.set(x, 0.8, z + 3);
      fill.position.set(x, 4.2, z + 4.2);
    },
  };
}
