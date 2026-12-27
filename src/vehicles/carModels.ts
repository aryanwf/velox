import { Group, Mesh, type Material, type Object3D } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { LAYER } from '../core/stages';
import type { AttachPoint, PlayerState, Vec3, VehicleSpec } from '../core/types';
import type { PartSlot, VehicleConfig, VehicleModelId } from '../core/vehicleConfig';
import { PLAYER_SPECS } from '../core/vehicleSpecs';
import h7Url from './assets/h7.glb?url';
import hatchUrl from './assets/hatch.glb?url';
import muscleUrl from './assets/muscle.glb?url';
import rallyUrl from './assets/rally.glb?url';
import gtUrl from './assets/gt.glb?url';

/** Cars that have a model so far. The others are drawn as the H7. */
export const BUILT_MODELS = ['h7', 'hatch', 'muscle', 'rally', 'gt'] as const;
export type BuiltModel = (typeof BUILT_MODELS)[number];
export const builtModel = (id: VehicleModelId): BuiltModel => BUILT_MODELS.find((built) => built === id) ?? 'h7';
/** One of something for every car that has a model. */
export const perModel = <T>(make: (id: BuiltModel) => T): Record<BuiltModel, T> =>
  Object.fromEntries(BUILT_MODELS.map((id) => [id, make(id)])) as Record<BuiltModel, T>;

/** Cars come to a snow stage caked already, and are fully covered after so many metres. */
const SNOW_AT_START = 0.6;
const SNOW_FULL = 0.95;
const SNOW_BUILDS = 1000;
/** Snow on a car after so many metres of snow road, 0..1. */
export const snowAfter = (metres: number): number => SNOW_AT_START + (SNOW_FULL - SNOW_AT_START) * Math.min(1, Math.max(0, metres) / SNOW_BUILDS);

/** For uTail in heroMaterial.ts: half width, height and place of the light bar. */
export const tailOf = ({ tail_R: [x, y, z] }: Readonly<Record<AttachPoint, Vec3>>): [number, number, number] => [x + 0.09, y + 0.03, z + 0.03];

/** Mud flaps hang behind the wheel. The wind pushes them back and shakes them; radians. */
export const flapPlace = ([x, y, z]: Vec3, radius: number): [number, number, number] => [x, y + 0.08, z + radius + 0.055];
export function flapSwing(speed: number, time: number, seed: number): number {
  const wind = Math.min(1, Math.abs(speed) / 45);
  return -(0.55 * wind + 0.09 * wind * Math.sin(time * 31 + seed * 1.9) + 0.05 * wind * Math.sin(time * 47 + seed));
}

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const FILES: Readonly<Record<BuiltModel, string>> = { h7: h7Url, hatch: hatchUrl, muscle: muscleUrl, rally: rallyUrl, gt: gtUrl };

const files = new Map<BuiltModel, Promise<ArrayBuffer>>();
const models = new Map<BuiltModel, Promise<Object3D>>();

/** Forgets a failed attempt, so that the next one tries again. */
function once<T>(store: Map<BuiltModel, Promise<T>>, id: BuiltModel, start: () => Promise<T>): Promise<T> {
  let made = store.get(id);
  if (!made) {
    made = start();
    store.set(id, made);
    made.catch(() => store.delete(id));
  }
  return made;
}

/** Downloads a car without unpacking it. Unpacking keeps the page busy, so while driving only this may run. */
export const fetchCar = (id: BuiltModel): Promise<ArrayBuffer> =>
  once(files, id, async () => {
    const response = await fetch(FILES[id]);
    if (!response.ok) throw new Error(`The model of ${id} could not be loaded: ${response.status}`);
    return response.arrayBuffer();
  });

export const loadCar = (id: BuiltModel): Promise<Object3D> =>
  once(models, id, async () => {
    const { scene } = await loader.parseAsync(await fetchCar(id), '');
    files.delete(id);
    return scene;
  });

/** One corner: the hub steers and rides up and down, the spinner turns, the caliper does not. */
interface Corner {
  readonly hub: Group;
  readonly spinner: Group;
  /** Mud flap, hanging from its top edge. */
  readonly flap: Group | null;
}

/** Parts that are modelled once at the origin and fitted to the four corners. */
const WHEEL_PART = /^(rims|tyres|disc|caliper|flap)_(?:([a-z]+)_)?([FR])$/;
/** Lighter copies made by lighter_copies() in tools/blender/carlib.py. */
const LEVEL = /^(mid|far)_(.*)$/;

export interface CarMaterials {
  readonly body: Material;
  readonly decals: Material;
  readonly glass: Material;
}

/** A complete car in the full version, with the light copy for the mirror. */
export interface FittedCar {
  readonly group: Group;
  readonly spec: VehicleSpec;
  choose(config: VehicleConfig): void;
  /** Moves wheels, flaps and steering wheel. `s` is the distance driven. Returns the heat of the hottest brake disc. */
  move(player: PlayerState, s: number, time: number): number;
}

/** Leaves the loaded model as it is: the rivals are built from it as well. */
export function fitCar(id: BuiltModel, model: Object3D, materials: CarMaterials): FittedCar {
  const spec = PLAYER_SPECS[id];
  const group = new Group();
  group.name = `car-${id}`;
  const parts = new Map<string, Object3D[]>();
  const remember = (name: string, node: Object3D) => parts.set(name, [...(parts.get(name) ?? []), node]);
  const hasFlaps = model.children.some((node) => node.name === 'flap_F');

  const corners: Corner[] = spec.wheels.map(({ position: [x, y, z], radius }) => {
    const hub = new Group();
    const spinner = new Group();
    hub.position.set(x, y, z);
    // Modelled for the right-hand side. A half turn keeps the outside out, and the normals too.
    if (x < 0) spinner.rotation.y = Math.PI;
    hub.add(spinner);
    group.add(hub);
    let flap: Group | null = null;
    if (hasFlaps) {
      flap = new Group();
      flap.position.set(...flapPlace([x, y, z], radius));
      group.add(flap);
    }
    return { hub, spinner, flap };
  });
  const steering = new Group();
  const marker = model.getObjectByName('steering_at');
  if (marker) {
    steering.position.copy(marker.position);
    steering.quaternion.copy(marker.quaternion);
  }
  const column = new Group();
  steering.add(column);
  group.add(steering);

  for (const original of model.children) {
    if (!(original instanceof Mesh)) continue;
    // Shares the geometry.
    const node: Mesh = original.clone();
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
      corners.forEach(({ hub, spinner, flap }, i) => {
        if ((i < 2 ? 'F' : 'R') !== wheel[3]) return;
        const copy = new Mesh(node.geometry, node.material);
        copy.layers.set(layer);
        if (wheel[1] === 'caliper') {
          if (i % 2 === 0) copy.scale.x = -1;
          hub.add(copy);
        } else if (wheel[1] === 'flap') flap?.add(copy);
        else spinner.add(copy);
        remember(name, copy);
      });
    } else if (name === 'steering') {
      column.add(node);
    } else {
      group.add(node);
      remember(name, node);
    }
  }

  return {
    group,
    spec,
    choose(config) {
      for (const [name, nodes] of parts) {
        const [, slot, option] = /^(?:decal_)?([a-zA-Z]+)_([a-z]+)/.exec(name) ?? [];
        if (!slot || !(slot in config.parts)) continue;
        // Until an option is modelled, the stock part stays on.
        const wanted = config.parts[slot as PartSlot];
        const exists = [...parts.keys()].some((key) => key.startsWith(`${slot}_${wanted}`));
        for (const node of nodes) node.visible = option === (exists ? wanted : 'stock');
      }
    },
    move(player, s, time) {
      let heat = 0;
      corners.forEach(({ hub, spinner, flap }, i) => {
        const { position, radius, steered } = spec.wheels[i]!;
        const wheel = player.wheels?.[i];
        const steer = wheel?.steer ?? (steered ? player.podSteer : 0);
        const spin = wheel?.spin ?? s / radius;
        const side = position[0] < 0 ? -1 : 1;
        hub.position.y = position[1] + (wheel?.travel ?? 0);
        hub.rotation.set(0, -steer, -side * (wheel?.camber ?? -0.018), 'YXZ');
        // Turns about the axle of the hub, which points right on both sides, so the sign is the same.
        spinner.rotation.set(-(spin % (2 * Math.PI)), side < 0 ? Math.PI : 0, 0, 'XYZ');
        heat = Math.max(heat, wheel?.brakeHeat ?? 0);
        if (flap) flap.rotation.x = flapSwing(player.speed, time, i);
      });
      column.rotation.z = -(player.wheels?.[0]?.steer ?? player.podSteer) * 7;
      return heat;
    },
  };
}
