import { Color, Group, Mesh, Vector3, type Object3D } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { LightEmitter } from '../core/lights';
import { LAYER } from '../core/stages';
import type { AttachPoint, GameContext, PlayerState } from '../core/types';
import { defaultVehicleConfig, type PartSlot, type VehicleConfig } from '../core/vehicleConfig';
import { HERO_ATTACH } from '../core/vehicleSpecs';
import modelUrl from './assets/hero.glb?url';
import { createDecalAtlas } from './heroDecals';
import { createHeroMaterials } from './heroMaterial';

// Loaded before createVehicles runs, so a frozen screenshot never misses the car.
const model = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(modelUrl);

export interface Hero {
  readonly group: Group;
  readonly config: VehicleConfig;
  applyConfig(config: VehicleConfig): void;
  attachPoint(name: AttachPoint, out: Vector3): Vector3;
  update(player: PlayerState, x: number, z: number, yaw: number): void;
}

const POD_KEYS = ['FL', 'FR', 'RL', 'RR'] as const;

/** The model is built by tools/blender/hero.py. It is drawn the same at every stage. */
export function createHero(ctx: GameContext): Hero {
  const { lights } = ctx;
  const group = new Group();
  group.name = 'hero';

  const atlas = createDecalAtlas();
  const materials = createHeroMaterials(ctx, atlas.texture);
  const parts = new Map<string, Object3D>();
  const pods: { pivot: Group; index: number; rest: number }[] = [];
  for (const node of [...model.scene.children]) {
    if (!(node instanceof Mesh)) continue;
    const { name } = node;
    node.material = name === 'glass' ? materials.glass : name.startsWith('decal') ? materials.decals : materials.body;
    node.layers.set(LAYER.SHARED);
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
      pods.push({ pivot, index: POD_KEYS.indexOf(pod[1] as (typeof POD_KEYS)[number]), rest: pivot.position.y });
    } else {
      group.add(node);
    }
    parts.set(name, node);
  }

  const emitter = (color: number, intensity: number, range: number): LightEmitter =>
    lights.add({ position: new Vector3(), color: new Color(color), intensity, range, volumetric: 0, priority: 50, enabled: true });
  const thruster = emitter(0x6fe4ff, 0.6, 6);
  const tail = emitter(0xff2a14, 1, 8);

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
      const tilt = player.podTilt ?? 0.22 * player.steer;
      group.position.set(x, player.bob, z);
      group.rotation.set(player.pitch, yaw, -player.roll, 'YXZ');
      for (const { pivot, index, rest } of pods) {
        pivot.rotation.set(-0.06 * player.thrust - 0.08 * player.boost + 0.12 * player.brake, index < 2 ? -player.podSteer : 0, -tilt, 'YXZ');
        // The housings leave about 4 cm of travel either way.
        pivot.position.y = rest + Math.min(0.04, Math.max(-0.04, player.pods[index]?.compression ?? 0));
      }
      const { uZoneLight, uDamage } = materials.uniforms;
      uZoneLight.value[0] = 4 + 7 * player.brake;
      uZoneLight.value[2] = 6 + 2.5 * player.thrust + 6 * player.boost;
      uDamage.value = player.damage ?? 0;
      tail.intensity = 1 + 4 * player.brake;
      thruster.intensity = 0.6 + 3 * player.boost;
      thruster.position.set(x, 0.3, z + 2.7);
      tail.position.set(x, 0.8, z + 3);
    },
  };
}
