import { Color, Group, type Matrix4, Mesh, Vector3, type IUniform, type Object3D } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { LAYER } from '../core/stages';
import { trackPoint } from '../core/track';
import type { AttachPoint, GameContext, PlayerState } from '../core/types';
import { defaultVehicleConfig, type PartSlot, type VehicleConfig } from '../core/vehicleConfig';
import { HERO_ATTACH, HERO_SPEC } from '../core/vehicleSpecs';
import modelUrl from './assets/h7.glb?url';
import { createContactShadow } from './contactShadow';
import { createDecalAtlas } from './heroDecals';
import { createHeroMaterials } from './heroMaterial';
import { standOnRoad } from './stance';

// Loaded before createVehicles runs, so a frozen screenshot never misses the car.
export const heroModel = (await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(modelUrl)).scene;

export interface Hero {
  readonly group: Group;
  /** 0 on the street, 1 in the showroom: what the paint reflects. */
  readonly studio: IUniform<number>;
  readonly carInverse: IUniform<Matrix4>;
  readonly config: VehicleConfig;
  applyConfig(config: VehicleConfig): void;
  attachPoint(name: AttachPoint, out: Vector3): Vector3;
  /** `s` is the distance driven, for wheels that have no spin of their own yet. */
  update(player: PlayerState, x: number, z: number, yaw: number, s: number): void;
}

/** One corner: the hub steers and rides up and down, the spinner turns, the caliper does not. */
interface Corner {
  readonly hub: Group;
  readonly spinner: Group;
}

/** Parts that are modelled once at the origin and fitted to the four corners. */
const WHEEL_PART = /^(rims|tyres|disc|caliper)_(?:([a-z]+)_)?([FR])$/;
/** Lighter copies made by lighter_copies() in tools/blender/carlib.py. */
const LEVEL = /^(mid|far)_(.*)$/;

/** The model is built by tools/blender/h7.py. */
export function createHero(ctx: GameContext): Hero {
  const group = new Group();
  group.name = 'hero';
  const atlas = createDecalAtlas();
  const materials = createHeroMaterials(ctx, atlas.texture);
  const parts = new Map<string, Object3D[]>();
  const remember = (name: string, node: Object3D) => parts.set(name, [...(parts.get(name) ?? []), node]);

  const corners: Corner[] = HERO_SPEC.wheels.map(({ position: [x, y, z] }) => {
    const hub = new Group();
    const spinner = new Group();
    hub.position.set(x, y, z);
    // Modelled for the right-hand side. A half turn keeps the outside out, and the normals too.
    if (x < 0) spinner.rotation.y = Math.PI;
    hub.add(spinner);
    group.add(hub);
    return { hub, spinner };
  });
  const steering = new Group();
  const marker = heroModel.getObjectByName('steering_at');
  if (marker) {
    steering.position.copy(marker.position);
    steering.quaternion.copy(marker.quaternion);
  }
  const road = trackPoint();
  const column = new Group();
  steering.add(column);
  group.add(steering);

  for (const node of [...heroModel.children]) {
    if (!(node instanceof Mesh)) continue;
    const [, level, base] = LEVEL.exec(node.name) ?? [];
    // The player's car needs no middle level: it is for rivals.
    if (level === 'mid') continue;
    const name = base ?? node.name;
    // The mirror draws the light copy, everything else the full car.
    const layer = level === 'far' ? LAYER.REFLECTION_ONLY : LAYER.DETAIL_NO_REFLECT;
    node.material = name === 'glass' ? materials.glass : name.startsWith('decal') ? materials.decals : materials.body;
    node.layers.set(layer);
    if (name === 'glass') node.renderOrder = 2;
    else if (name.startsWith('decal')) node.renderOrder = 1;
    const wheel = WHEEL_PART.exec(name);
    if (wheel) {
      corners.forEach(({ hub, spinner }, i) => {
        if ((i < 2 ? 'F' : 'R') !== wheel[3]) return;
        const copy = new Mesh(node.geometry, node.material);
        copy.layers.set(layer);
        if (wheel[1] === 'caliper') {
          if (i % 2 === 0) copy.scale.x = -1;
          hub.add(copy);
        } else spinner.add(copy);
        remember(name, copy);
      });
    } else if (name === 'steering') {
      column.add(node);
    } else {
      group.add(node);
      remember(name, node);
    }
  }

  const shadow = createContactShadow(ctx, HERO_SPEC);
  group.add(shadow);

  // Red light on the road and on whatever is behind, only while braking.
  const wash = ctx.lights.add({
    kind: 'vehicle', position: new Vector3(), color: new Color(), intensity: 0, range: 14, volumetric: 0, priority: 50, enabled: true,
  });

  let config = defaultVehicleConfig();
  const applyConfig = (next: VehicleConfig) => {
    config = structuredClone(next);
    materials.apply(config);
    atlas.draw(config);
    wash.color.set(config.lights);
    for (const [name, nodes] of parts) {
      const [, slot, option] = /^(?:decal_)?([a-zA-Z]+)_([a-z]+)/.exec(name) ?? [];
      if (!slot || !(slot in config.parts)) continue;
      // Until an option is modelled, the stock part stays on.
      const wanted = config.parts[slot as PartSlot];
      const exists = [...parts.keys()].some((key) => key.startsWith(`${slot}_${wanted}`));
      for (const node of nodes) node.visible = option === (exists ? wanted : 'stock');
    }
  };
  applyConfig(config);

  return {
    group,
    studio: materials.uniforms.uStudio,
    carInverse: materials.uniforms.uCarInverse,
    get config() {
      return config;
    },
    applyConfig,
    attachPoint(name, out) {
      return out.fromArray(HERO_ATTACH[name]).applyQuaternion(group.quaternion).add(group.position);
    },
    update(player, x, z, yaw, s) {
      const { grade, bank } = ctx.track.sample(s, road);
      standOnRoad(group, x, z, grade, bank, { yaw, pitch: player.pitch, roll: player.roll, bob: player.bob });
      // Stays flat on the ground whatever the body does.
      shadow.position.y = 0.012 - player.bob;
      // On the street, render draws the shade under every car.
      shadow.visible = materials.uniforms.uStudio.value > 0.5;
      shadow.rotation.set(-player.pitch, 0, player.roll);
      group.updateMatrixWorld();
      materials.uniforms.uCarInverse.value.copy(group.matrixWorld).invert();
      let heat = 0;
      corners.forEach(({ hub, spinner }, i) => {
        const { position, radius, steered } = HERO_SPEC.wheels[i]!;
        const wheel = player.wheels?.[i];
        const steer = wheel?.steer ?? (steered ? player.podSteer : 0);
        const spin = wheel?.spin ?? s / radius;
        // Without wheel data the tyres stay on the road and the body moves above them.
        const travel =
          wheel?.travel ??
          Math.min(0.06, Math.max(-0.06, -player.bob + position[0] * Math.sin(player.roll) + position[2] * Math.sin(player.pitch)));
        const side = position[0] < 0 ? -1 : 1;
        hub.position.y = position[1] + travel;
        hub.rotation.set(0, -steer, -side * (wheel?.camber ?? -0.018), 'YXZ');
        // Turns about the axle of the hub, which points right on both sides, so the sign is the same.
        spinner.rotation.set(-(spin % (2 * Math.PI)), side < 0 ? Math.PI : 0, 0, 'XYZ');
        heat = Math.max(heat, wheel?.brakeHeat ?? 0);
      });
      column.rotation.z = -(player.wheels?.[0]?.steer ?? player.podSteer) * 7;

      const { uZoneLight, uDamage, uBrakeHeat } = materials.uniforms;
      uZoneLight.value[0] = 2.6 + 5 * player.brake;
      uZoneLight.value[5] = player.reversing ? 5 : 0;
      uBrakeHeat.value = heat;
      uDamage.value = player.damage;
      wash.intensity = 9 * player.brake;
      wash.position.set(x, group.position.y + 0.75, z + 3.1);
    },
  };
}
