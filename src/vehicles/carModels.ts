import { BufferAttribute, BufferGeometry, Group, Mesh, type Material, type Object3D } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { holdFile } from '../core/download';
import { LAYER } from '../core/stages';
import type { PlayerState, Vec3, VehicleSpec } from '../core/types';
import { KIT_SLOTS, kitDesign, RIDE_DROP, spoilerDesign, type KitSlot, type PartSlot, type VehicleConfig, type VehicleModelId } from '../core/vehicleConfig';
import { PLAYER_ATTACH, PLAYER_SPECS } from '../core/vehicleSpecs';
import { kitShape } from './bodyKit';
import { showDents } from './damage';
import { moveInsideMirror, MOVES } from './insideMirror';
import { addLight, underLettering } from './lightShapes';
import { LooseParts, mayLoosen } from './looseParts';
import { MergedParts } from './mergedParts';
import { spoilerShape } from './spoilers';
import { createWheelShapes, designSource, factoryWheels, wheelSet, type End, type WheelLevel, type WheelSet, type WheelSlot } from './wheelShapes';
import h7Url from './assets/h7.glb?url';
import hatchUrl from './assets/hatch.glb?url';
import muscleUrl from './assets/muscle.glb?url';
import rallyUrl from './assets/rally.glb?url';
import gtUrl from './assets/gt.glb?url';
import hyperUrl from './assets/hyper.glb?url';

/** Cars that have a model so far. The others are drawn as the H7. */
export const BUILT_MODELS = ['h7', 'hatch', 'muscle', 'rally', 'gt', 'hyper'] as const;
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

/** How far from the middle the tail lamps begin; 0 for one light from side to side. */
const TAIL_FROM: Readonly<Record<BuiltModel, number>> = { h7: 0.46, hatch: 0.5, muscle: 0.55, rally: 0.45, gt: 0, hyper: 0.12 };
/** For uTail in heroMaterial.ts: outer edge, height and place of the tail lamps, and their inner edge. */
export const tailOf = (id: BuiltModel): [number, number, number, number] => {
  const [x, y, z] = PLAYER_ATTACH[id].tail_R;
  return [x + 0.09, y + 0.03, z + 0.03, TAIL_FROM[id]];
};

/** Mud flaps hang behind the wheel. The wind pushes them back and shakes them; radians. */
export const flapPlace = ([x, y, z]: Vec3, radius: number): [number, number, number] => [x, y + 0.08, z + radius + 0.055];
/** About the gap between a tyre and its arch at the factory's height, metres. */
const ARCH_ROOM = 0.05;
/**
 * How far a wheel stands above its place in the body. The body's drop comes on top of the suspension's travel only as far
 * as the arch has room: a lowered car never takes a wheel further into its arch than the factory's does.
 */
export const wheelRise = (travel: number, drop: number): number => Math.min(travel + drop, Math.max(travel, ARCH_ROOM));
/** A lowered body leaves its mud flaps where they are, clear of the road. */
export const flapLift = (drop: number): number => Math.max(drop, 0);
export function flapSwing(speed: number, time: number, seed: number): number {
  const wind = Math.min(1, Math.abs(speed) / 45);
  return -(0.55 * wind + 0.09 * wind * Math.sin(time * 31 + seed * 1.9) + 0.05 * wind * Math.sin(time * 47 + seed));
}

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const URLS = { h7: h7Url, hatch: hatchUrl, muscle: muscleUrl, rally: rallyUrl, gt: gtUrl, hyper: hyperUrl };
/** Most are read after the start, when the other downloads have been let go of. */
const files = perModel((id) => holdFile(URLS[id]));

/** The models unpacked so far. */
export const CAR_MODELS: Partial<Record<BuiltModel, Object3D>> = {};
const unpacking: Partial<Record<BuiltModel, Promise<void>>> = {};

export function loadCar(id: BuiltModel): Promise<void> {
  return (unpacking[id] ??= loader.loadAsync(files[id]).then(({ scene }) => {
    if (id in MOVES) moveInsideMirror(scene, MOVES[id as keyof typeof MOVES]);
    CAR_MODELS[id] = scene;
    if (files[id].startsWith('blob:')) URL.revokeObjectURL(files[id]);
  }));
}

/** The cars whose files a look is made of: its own, and those whose factory rims it borrows. */
export function carsOf({ model, parts }: VehicleConfig): BuiltModel[] {
  const id = builtModel(model);
  const lent = (['F', 'R'] as const).flatMap((end) => designSource(parts.rims, id, end) ?? []);
  return [id, ...lent.map(builtModel)];
}

// The stock car is needed on every start: it is what the hero begins with, the ghost and most opponents.
await loadCar('h7');
/** Every car's wheel parts stay in CAR_MODELS, so that any car can be given another's. */
const WHEELS = createWheelShapes(CAR_MODELS);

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
  /** How far the body sits below its factory height, metres. The caller lowers the group; the wheels stay put. */
  readonly drop: number;
  /**
   * From now on the painted shapes carry a light list of triangles as well: see lightShapes.ts. Takes a while, so it is
   * done once per model, and before readyForDents(), which splits that list too.
   */
  lighten(): void;
  /** The same in steps, one shape at a time. */
  lightening(): Generator<void, void>;
  /**
   * From now on, parts that share a material and move together are drawn at once. Call when the shapes are final, that is
   * after readyForDents().
   */
  merge(): void;
  /** Moves wheels, flaps and steering wheel. `s` is the distance driven. Returns the heat of the hottest brake disc. */
  move(player: PlayerState, s: number, time: number): number;
  /**
   * Shows what `hits`, as in PlayerState, do to the shapes: after any hit the split triangles, which can bend, and where
   * it is bad enough bumpers and wing come loose.
   */
  loosen(hits: readonly number[], speed: number, time: number): void;
}

/** Takes the meshes out of the loaded model, so it can be called once per model, after loadCar(). */
export function fitCar(id: BuiltModel, materials: CarMaterials): FittedCar {
  const model = CAR_MODELS[id]!;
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

  for (const node of [...model.children]) {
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
    // One rim and one tyre to a corner are made below, whatever is chosen.
    if (wheel?.[1] === 'rims' || wheel?.[1] === 'tyres') continue;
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

  /** Rims and tyres keep their meshes; a choice only gives them other shapes. */
  const wheels: { readonly mesh: Mesh; readonly level: WheelLevel; readonly slot: WheelSlot; readonly end: End }[] = [];
  let light = false;
  const factory = factoryWheels(id);
  for (const level of ['', 'far_'] as const) {
    for (const slot of ['rims', 'tyres'] as const) {
      corners.forEach(({ spinner }, i) => {
        const end = i < 2 ? 'F' : 'R';
        const shape = WHEELS.get(id, level, slot, end, factory);
        if (!shape) return;
        const mesh = new Mesh(shape, materials.body);
        mesh.name = `${level}${slot}_${end}`;
        mesh.layers.set(level === 'far_' ? LAYER.REFLECTION_ONLY : LAYER.DETAIL_NO_REFLECT);
        spinner.add(mesh);
        wheels.push({ mesh, level, slot, end });
      });
    }
  }
  const fitWheels = (set: WheelSet) => {
    for (const { mesh, level, slot, end } of wheels) {
      const shape = WHEELS.get(id, level, slot, end, set);
      if (!shape || shape === mesh.geometry) continue;
      if (light && level === '') addLight(shape);
      // Only what is chosen stays in the memory of the graphics card.
      mesh.geometry.dispose();
      mesh.geometry = shape;
    }
  };

  /**
   * A part built in code: one mesh in the full car and one in the copy for the mirror, for whichever design is chosen.
   * Returns what gives them their shapes, or none.
   */
  const builtPart = (name: string) => {
    const meshes = (['', 'far_'] as const).map((level) => {
      // Empty, but with the models' attributes: three.js builds shaders for hidden meshes too.
      const none = new BufferGeometry();
      for (const [key, size] of [['position', 3], ['normal', 3], ['uv', 2], ['uv1', 2], ['uv2', 2]] as const) none.setAttribute(key, new BufferAttribute(new Float32Array(0), size));
      const mesh = new Mesh(none, materials.body);
      mesh.name = `${level}${name}`;
      mesh.layers.set(level === 'far_' ? LAYER.REFLECTION_ONLY : LAYER.DETAIL_NO_REFLECT);
      group.add(mesh);
      remember(name, mesh);
      return { mesh, level, none, shape: none as BufferGeometry };
    });
    return (shapeAt: ((level: WheelLevel) => BufferGeometry) | null) => {
      for (const part of meshes) {
        const shape = shapeAt ? shapeAt(part.level) : part.none;
        if (shape === part.shape) continue;
        // Only what is chosen stays in the memory of the graphics card.
        part.shape.dispose();
        part.mesh.geometry = part.shape = shape;
      }
    };
  };
  const fitSpoiler = builtPart('spoiler_built');
  /** Named as parts of their slot, so that a splitter comes loose with the bumper it is on. */
  const fitKit = KIT_SLOTS.map((slot) => ({ slot, fit: builtPart(`${slot}_kit`) }));

  const looseParts = new LooseParts(parts);
  let drop = 0;

  // Made now, so that they are there when render decides what casts shadows. They stay empty until merge().
  const merged: MergedParts[] = [];
  const made = new Map<string, BufferGeometry>();
  for (const node of [group, ...corners.map(({ spinner }) => spinner)]) {
    const alike = new Map<string, Mesh[]>();
    for (const mesh of node.children) {
      if (!(mesh instanceof Mesh)) continue;
      // What is behind the driver is left out of view in the cockpit, and stays by itself. The light copy is too small for that.
      const behind = mesh.layers.mask === 1 << LAYER.DETAIL_NO_REFLECT && /^(rearBumper|spoiler)_/.test(mesh.name);
      const key = `${(mesh.material as Material).id} ${mesh.layers.mask} ${mesh.renderOrder} ${behind}`;
      alike.set(key, [...(alike.get(key) ?? []), mesh]);
    }
    for (const meshes of alike.values()) {
      if (meshes.length < 2) continue;
      const unit = new MergedParts(meshes, meshes.some(mayLoosen), made);
      node.add(unit.mesh);
      merged.push(unit);
    }
  }
  /** Parts of options that are not chosen. */
  const off = new Set<Object3D>();
  let merging = false;
  const fit = () => {
    // Only the wholes of this choice are kept: every rim on every tyre would add up.
    made.clear();
    for (const unit of merged) unit.fit((mesh) => !off.has(mesh));
  };

  function* lightening() {
    light = true;
    const lettering: BufferGeometry[] = [];
    // The merged sheets are still empty.
    group.traverse((node) => node instanceof Mesh && node.material === materials.decals && node.geometry.index && lettering.push(node.geometry));
    const covered = underLettering(lettering);
    const painted: Mesh[] = [];
    group.traverse((node) => {
      // Glass mirrors the street and would show it, and the steering wheel is small. The parts built in code are light already.
      if (node instanceof Mesh && node.material === materials.body && node.layers.mask === 1 << LAYER.DETAIL_NO_REFLECT && !/^steering$|_(built|kit)$/.test(node.name)) painted.push(node);
    });
    for (const node of painted) {
      yield;
      // Only what hangs on the car itself lies in the same space as the lettering; wheels are modelled at the origin.
      addLight(node.geometry, node.parent === group ? covered(node.geometry) : null);
    }
  }

  return {
    group,
    spec,
    lightening,
    get drop() {
      return drop;
    },
    loosen(hits, speed, time) {
      looseParts.update(hits, speed, time, drop);
      // As the shaders do: only a car that was hit has anything to bend.
      const hit = hits.some((value) => value > 0);
      for (const node of group.children) if (node instanceof Mesh) showDents(node.geometry, hit);
      for (const unit of merged) unit.rest();
    },
    lighten() {
      for (const _ of lightening());
    },
    merge() {
      merging = true;
      fit();
    },
    choose(config) {
      drop = RIDE_DROP[config.parts.ride];
      fitWheels(wheelSet(config));
      const design = spoilerDesign(config);
      fitSpoiler(design && ((level) => spoilerShape(id, design, level)));
      for (const { slot, fit } of fitKit) {
        const kit = kitDesign(config, slot);
        fit(kit && ((level) => kitShape(id, kit, level)));
      }
      for (const [name, nodes] of parts) {
        const [, slot, option] = /^(?:decal_)?([a-zA-Z]+)_([a-z]+)/.exec(name) ?? [];
        if (!slot || !(slot in config.parts)) continue;
        // Until an option is modelled, the stock part stays on. 'none' needs no model.
        const wanted = config.parts[slot as PartSlot];
        const built = slot === 'spoiler' && design !== null;
        const exists = built || wanted === 'none' || [...parts.keys()].some((key) => key.startsWith(`${slot}_${wanted}`));
        for (const node of nodes) {
          // What the kit adds is beside the factory's part, not in its place.
          node.visible = option === 'kit' ? kitDesign(config, slot as KitSlot) !== null : option === (built ? 'built' : exists ? wanted : 'stock');
          node.userData['cold'] = !node.visible;
          if (node.visible) off.delete(node);
          else off.add(node);
        }
      }
      // The new part hangs where it is, not where the factory's did.
      looseParts.measure((node) => !off.has(node));
      if (merging) fit();
    },
    move(player, s, time) {
      let heat = 0;
      corners.forEach(({ hub, spinner, flap }, i) => {
        const { position, radius, steered } = spec.wheels[i]!;
        const wheel = player.wheels?.[i];
        const steer = wheel?.steer ?? (steered ? player.podSteer : 0);
        const spin = wheel?.spin ?? s / radius;
        const side = position[0] < 0 ? -1 : 1;
        hub.position.y = position[1] + wheelRise(wheel?.travel ?? 0, drop);
        hub.rotation.set(0, -steer, -side * (wheel?.camber ?? -0.018), 'YXZ');
        // Turns about the axle of the hub, which points right on both sides, so the sign is the same.
        spinner.rotation.set(-(spin % (2 * Math.PI)), side < 0 ? Math.PI : 0, 0, 'XYZ');
        heat = Math.max(heat, wheel?.brakeHeat ?? 0);
        if (flap) {
          flap.position.y = flapPlace(position, radius)[1] + flapLift(drop);
          flap.rotation.x = flapSwing(player.speed, time, i);
        }
      });
      column.rotation.z = -(player.wheels?.[0]?.steer ?? player.podSteer) * 7;
      return heat;
    },
  };
}
