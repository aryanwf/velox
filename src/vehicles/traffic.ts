import { Color, Euler, Matrix4, Quaternion, Vector3, type Material } from 'three';
import { LAYER } from '../core/stages';
import { lerpState, type FrameInfo, type GameContext, type ParkedVehicle } from '../core/types';
import { TRAFFIC_SPECS } from '../core/vehicleSpecs';
import { TRAFFIC_MODELS } from './assets/traffic';
import { Fleet, type Signal, type TrafficMaterials } from './trafficMaterial';

/** Metres from the player's car. */
const NEAR = 20;
const MID = 65;
/** A bus this far back has left the view of the chase camera. */
const BEHIND = 14;

const CARS = [0x0b0c0e, 0x16191d, 0x3a3f44, 0x6d7276, 0x8f9394, 0xb9bab4, 0x12233a, 0x1d3a52, 0x5a1512, 0x2a3329, 0x4a3b2c];
/** Paint by type; anything else picks from CARS. */
const PAINT: Readonly<Record<string, readonly number[]>> = {
  sedan: [...CARS, 0xb9770f, 0xb9770f, 0xb9770f],
  van: [0xb4b5ae, 0x8f9394, 0x3a3f44, 0x16191d, 0x1d3a52, 0x5a1512, 0xa9a698],
  truck: [0x23405a, 0x5a1512, 0xa9a698, 0x2a3329, 0x16191d, 0x9a6212],
  bus: [0x17424a, 0x9c9a8c, 0x5a1512, 0x1d3a52, 0x8a6414],
};
const ONE = new Vector3(1, 1, 1);
/** Parked vehicles have every lamp off. The shader reads this from the brake value. */
const LAMPS_OFF = -1;
export const MAX_PARKED = 72;

const fraction = (v: number) => v - Math.floor(v);

/**
 * One set of instanced meshes per vehicle type and level of detail: draw calls do not grow with traffic.
 * The mirror never sees the near model. Close cars get the middle one there, on a layer of its own.
 */
export function createTraffic(
  ctx: GameContext,
  materials: TrafficMaterials,
  maxDriving: number,
): (frame: FrameInfo, parked: readonly ParkedVehicle[]) => void {
  const max = maxDriving + MAX_PARKED;
  const { scene, space } = ctx;

  const types = TRAFFIC_SPECS.map(({ name }) => {
    const { parts, scale } = TRAFFIC_MODELS[name]!;
    const fleet = (part: string, layer: number, material: Material) => {
      const f = new Fleet(parts.get(`${name}_${part}`)!, material, max, scale);
      f.mesh.name = `traffic-${name}-${part}`;
      f.mesh.layers.set(layer);
      scene.add(f.mesh);
      return f;
    };
    const near = [
      fleet('0', LAYER.DETAIL_NO_REFLECT, materials.body),
      fleet('0_glass', LAYER.DETAIL_NO_REFLECT, materials.glass),
      fleet('1', LAYER.REFLECTION_ONLY, materials.body),
    ];
    const mid = [fleet('1', LAYER.SHARED, materials.body)];
    const far = [fleet('2', LAYER.SHARED, materials.body)];
    return { scale: new Vector3().setScalar(scale), paint: PAINT[name] ?? CARS, near, mid, far, all: [...near, ...mid, ...far] };
  });

  const matrix = new Matrix4();
  const turn = new Matrix4();
  const rotation = new Quaternion();
  const euler = new Euler();
  const position = new Vector3();
  const color = new Color();

  return (frame, parked) => {
    for (const type of types) for (const fleet of type.all) fleet.begin();
    // Not the camera: it moves after the vehicles, and has not moved at all in the first frame.
    const player = lerpState(frame.sim.player, frame.alpha).s;
    // Rivals borrow a traffic model until they have their own.
    for (const car of [...frame.sim.traffic, ...frame.sim.rivals]) {
      const type = types[car.type];
      if (!type) continue;
      const { s, x, yaw } = lerpState(car, frame.alpha);
      const seed = fraction(car.variant * 61.7);
      const bob = car.bob + 0.03 * Math.sin(frame.time * 1.7 + car.id);
      const roll = car.roll + 0.006 * Math.sin(frame.time * 1.1 + car.id * 2.3);
      if (s < player - BEHIND) continue;
      const z = space.toZ(s);
      turn.compose(position.set(x, bob, z), rotation.setFromEuler(euler.set(car.pitch - 0.012 * car.brake, yaw, -roll, 'YXZ')), ONE);
      matrix.copy(turn).scale(type.scale);
      color.set(type.paint[Math.floor(car.variant * type.paint.length)] ?? type.paint[0]!);
      const wear = Math.min(1, 0.35 + 0.65 * fraction(car.variant * 17.3) + 0.5 * car.damage);
      const flash = fraction(frame.time * 1.5 + seed) < 0.5;
      const signal: Signal = !flash ? 0 : car.wrecked ? 3 : car.indicator < 0 ? 1 : car.indicator > 0 ? 2 : 0;
      // A wreck's lamps stutter instead of going out for good.
      const brake = car.wrecked && Math.sin(frame.time * 31 + car.id) + Math.sin(frame.time * 12.7) < 1.1 ? -1 : car.brake;
      const distance = Math.abs(s - player);
      for (const fleet of distance < NEAR ? type.near : distance < MID ? type.mid : type.far) fleet.add(matrix, color, wear, brake, seed, signal);
    }
    let standing = 0;
    for (const { s, x, y, yaw, type: index, variant } of parked) {
      const type = types[index];
      if (!type || s < player - BEHIND) continue;
      if (++standing > MAX_PARKED) break;
      matrix.compose(position.set(x, y, space.toZ(s)), rotation.setFromEuler(euler.set(0, yaw, 0, 'YXZ')), type.scale);
      color.set(type.paint[Math.floor(variant * type.paint.length)] ?? type.paint[0]!);
      const distance = Math.abs(s - player);
      const wear = 0.35 + 0.65 * fraction(variant * 17.3);
      for (const fleet of distance < NEAR ? type.near : distance < MID ? type.mid : type.far) fleet.add(matrix, color, wear, LAMPS_OFF, fraction(variant * 61.7));
    }
    for (const type of types) for (const fleet of type.all) fleet.end();
  };
}
