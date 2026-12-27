import type { BufferGeometry, Mesh } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import bus from './bus.glb?url';
import coach from './coach.glb?url';
import coupe from './coupe.glb?url';
import lorry from './lorry.glb?url';
import pickup from './pickup.glb?url';
import police from './police.glb?url';
import sedan from './sedan.glb?url';
import suv from './suv.glb?url';
import trailer from './trailer.glb?url';
import truck from './truck.glb?url';
import van from './van.glb?url';
import wheels from './wheels.glb?url';

/** Written by tools/blender/traffic/build.py. Positions are quantised: multiply them by `scale`. */
export interface TrafficModel {
  readonly scale: number;
  /** By node name: `coupe_0`, `coupe_0_glass`, `coupe_1`, `coupe_2`, `wheel_coupe`... */
  readonly parts: ReadonlyMap<string, BufferGeometry>;
}

async function load(url: string): Promise<TrafficModel> {
  const { scene } = await new GLTFLoader().loadAsync(url);
  const parts = new Map(scene.children.map((node) => [node.name, (node as Mesh).geometry]));
  return { scale: scene.children[0]!.scale.x, parts };
}

const files: Record<string, string> = { bus, coach, coupe, lorry, pickup, police, sedan, suv, trailer, truck, van, wheels };

// Awaited here so that the models exist before createVehicles() runs: a frozen frame is drawn only once.
export const TRAFFIC_MODELS: Readonly<Record<string, TrafficModel>> = Object.fromEntries(
  await Promise.all(Object.entries(files).map(async ([name, url]) => [name, await load(url)] as const)),
);
