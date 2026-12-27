import { Color, Euler, Matrix4, Quaternion, Vector3, type Material } from 'three';
import { SIM_DT } from '../core/config';
import { LAYER } from '../core/stages';
import { lerpState, type FrameInfo, type GameContext, type OncomingVehicle, type ParkedVehicle, type TrafficCarState, type VehicleSpec } from '../core/types';
import { TRAFFIC_SPECS } from '../core/vehicleSpecs';
import { TRAFFIC_MODELS } from './assets/traffic';
import { createTrafficMaterials, Fleet, WheelFleet, withBlurRing, type BlurRing, type Look } from './trafficMaterial';

/** Metres from the player's car. */
const NEAR = 20;
/** Parked ones stand off to the side, and there are many of them. */
const NEAR_PARKED = 11;
const MID = 65;
/** The most parked vehicles drawn at once. */
export const MAX_PARKED = 72;
/** The most vehicles drawn at once on a carriageway that nobody can reach. */
export const MAX_ONCOMING = 64;
/** World still lowers parked vehicles by this share of their clearance, from when they sagged on their pods. */
const PARKED_SAG = 0.7;
/** Half the distance over which two levels of detail fade into each other. */
const BLEND = 2;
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
const FLASHES_PER_SECOND = 1.5;

/** Behind the player counts double: little of it is in view. */
const distanceFrom = (player: number, s: number) => (s < player ? 2 * (player - s) : s - player);
const fraction = (v: number) => v - Math.floor(v);
/** A fixed random number for each whole n. */
const noise = (n: number) => fraction(Math.sin(n * 12.9898) * 43758.5453);
/** 1 well inside `limit`, 0 well outside. */
const inside = (distance: number, limit: number) => Math.min(1, Math.max(0, (limit + BLEND - distance) / (2 * BLEND)));

/**
 * One set of instanced meshes per vehicle type and level of detail: draw calls do not grow with traffic.
 * The mirror never sees the near model. Close cars get the middle one there, on a layer of its own.
 */
export function createTraffic(ctx: GameContext, maxDriving: number): (frame: FrameInfo, parked: readonly ParkedVehicle[], oncoming: readonly OncomingVehicle[]) => void {
  const max = maxDriving + MAX_PARKED + MAX_ONCOMING;
  const { scene, space } = ctx;
  const materials = createTrafficMaterials(ctx);
  const wheels = createWheels(ctx, materials.wheel, max);

  const types = TRAFFIC_SPECS.map((spec) => {
    const { name } = spec;
    const { parts, scale } = TRAFFIC_MODELS[name]!;
    const fleet = (part: string, layer: number, material: Material) => {
      const f = new Fleet(parts.get(`${name}_${part}`)!, material, max, scale);
      f.mesh.name = `traffic-${name}-${part}`;
      f.mesh.layers.set(layer);
      scene.add(f.mesh);
      return f;
    };
    const near = fleet('0', LAYER.DETAIL_NO_REFLECT, materials.body);
    const glass = fleet('0_glass', LAYER.DETAIL_NO_REFLECT, materials.glass);
    const mirrored = fleet('1', LAYER.REFLECTION_ONLY, materials.body);
    const middle = fleet('1', LAYER.SHARED, materials.body);
    const far = fleet('2', LAYER.SHARED, materials.body);
    return { spec, scale: new Vector3().setScalar(scale), paint: PAINT[name] ?? CARS, near, glass, mirrored, middle, far, all: [near, glass, mirrored, middle, far] };
  });

  const matrix = new Matrix4();
  const rotation = new Quaternion();
  const euler = new Euler();
  const position = new Vector3();
  const look: Look = { paint: new Color(), wear: 0, brake: 0, seed: 0, signal: 0, damage: 0, lights: 1 };

  /** Paint, dirt and plate, which a vehicle keeps for life. */
  function dress(type: (typeof types)[number], variant: number, damage: number): void {
    look.paint.set(type.paint[Math.floor(variant * type.paint.length)] ?? type.paint[0]!);
    look.wear = Math.min(1, 0.35 + 0.65 * fraction(variant * 17.3) + 0.5 * damage);
    look.damage = damage;
    look.seed = fraction(variant * 61.7);
  }

  /** The body at `matrix`, in the level of detail for its distance, or in two of them while they fade. */
  function show(type: (typeof types)[number], distance: number, limit: number): void {
    const near = inside(distance, limit);
    const middle = inside(distance, MID);
    if (near > 0) {
      type.near.add(matrix, look, near);
      type.glass.add(matrix, look, near);
      type.mirrored.add(matrix, look);
    }
    if (near < 1 && middle > 0) type.middle.add(matrix, look, near > 0 ? -near : middle);
    if (middle < 1) type.far.add(matrix, look, middle > 0 ? -middle : 1);
  }

  return (frame, parked, oncoming) => {
    for (const type of types) for (const fleet of type.all) fleet.begin();
    wheels.begin();
    // Not the camera: it moves after the vehicles, and has not moved at all in the first frame.
    const player = lerpState(frame.sim.player, frame.alpha).s;
    for (const car of frame.sim.traffic) {
      const type = types[car.type];
      if (!type) continue;
      const { s, x, yaw } = lerpState(car, frame.alpha);
      if (s < player - BEHIND) continue;
      // The body moves on its springs; the wheels stay on the road.
      const bob = Math.min(0.08, Math.max(-0.08, car.bob));
      euler.set(car.pitch - 0.010 * car.brake, yaw, -car.roll, 'YXZ');
      matrix.compose(position.set(x, bob, space.toZ(s)), rotation.setFromEuler(euler), type.scale);

      dress(type, car.variant, car.damage);
      look.brake = car.brake;
      const lit = fraction(frame.time * FLASHES_PER_SECOND + noise(car.id)) < 0.5;
      look.signal = !lit ? 0 : car.wrecked ? 3 : car.indicator < 0 ? 1 : car.indicator > 0 ? 2 : 0;
      look.lights = !car.wrecked ? 1 : noise(Math.floor(frame.time * 13) + car.id * 31) > 0.6 ? 0.9 : 0.06;

      const distance = distanceFrom(player, s);
      show(type, distance, NEAR);
      if (distance < NEAR + BLEND) wheels.add(type.spec, position.setY(0), yaw, s, car.speed, steerOf(car, type.spec, ctx.track.curvature(s)), look, inside(distance, NEAR));
    }
    let standing = 0;
    for (const { s, x, y, yaw, type: index, variant } of parked) {
      const type = types[index];
      if (!type || s < player - BEHIND) continue;
      if (++standing > MAX_PARKED) break;
      position.set(x, y + PARKED_SAG * type.spec.hoverHeight, space.toZ(s));
      matrix.compose(position, rotation.setFromEuler(euler.set(0, yaw, 0, 'YXZ')), type.scale);
      dress(type, variant, 0);
      look.brake = look.signal = look.lights = 0;
      const distance = distanceFrom(player, s);
      show(type, distance, NEAR_PARKED);
      // Left as they were parked: each wheel at some angle, some with the steering turned.
      if (distance < NEAR_PARKED + BLEND) wheels.add(type.spec, position, yaw, variant * 9, 0, (fraction(variant * 7.7) - 0.5) * 0.5, look, inside(distance, NEAR_PARKED));
    }
    // Across a median: never close enough for the near model or turning wheels.
    for (let i = 0; i < Math.min(oncoming.length, MAX_ONCOMING); i++) {
      const { s, x, yaw, type: index, variant } = oncoming[i]!;
      const type = types[index];
      if (!type) continue;
      matrix.compose(position.set(x, 0, space.toZ(s)), rotation.setFromEuler(euler.set(0, yaw, 0, 'YXZ')), type.scale);
      dress(type, variant, 0);
      look.brake = look.signal = 0;
      look.lights = 1;
      show(type, distanceFrom(player, s), -BLEND);
    }
    for (const type of types) for (const fleet of type.all) fleet.end();
    wheels.end();
  };
}

/** Which wheel each type wears, front and rear. Designs are in tools/blender/traffic/wheels.py. */
const WHEELS: Readonly<Record<string, readonly [front: string, rear: string]>> = {
  coupe: ['coupe', 'coupe'],
  van: ['van', 'van'],
  truck: ['heavy', 'dual'],
  sedan: ['sedan', 'sedan'],
  suv: ['suv', 'suv'],
  bus: ['heavy', 'dual'],
};
/** Radius and width of each design as modelled; a car with other tyres stretches them. */
const DESIGNS: Readonly<Record<string, readonly [radius: number, width: number]>> = {
  coupe: [0.34, 0.245],
  sedan: [0.34, 0.235],
  suv: [0.375, 0.255],
  van: [0.355, 0.225],
  heavy: [0.48, 0.28],
  dual: [0.48, 0.58],
};
/** How each design blurs: number of spokes or holes, and how much of the circle they cover. */
const BLUR: Readonly<Record<string, BlurRing & { spokes: number; cover: number }>> = {
  coupe: { rim: 0.248, hubFace: 0.062, rimFace: 0.086, shade: 0.16, spokes: 10, cover: 0.3 },
  sedan: { rim: 0.236, hubFace: 0.066, rimFace: 0.084, shade: 0.62, spokes: 10, cover: 0.42 },
  suv: { rim: 0.258, hubFace: 0.068, rimFace: 0.09, shade: 0.62, spokes: 6, cover: 0.4 },
  van: { rim: 0.208, hubFace: 0.05, rimFace: 0.05, shade: 0.49, spokes: 10, cover: 0.85 },
  heavy: { rim: 0.29, hubFace: 0.07, rimFace: 0.07, shade: 0.49, spokes: 10, cover: 0.82 },
  dual: { rim: 0.29, hubFace: 0.078, rimFace: 0.078, shade: 0.49, spokes: 10, cover: 0.82 },
};
/** The picture is thought of as exposed this long, whatever the real frame rate: screenshots must not depend on it. */
const EXPOSURE = 1 / 60;
const MAX_STEER = 0.55;

/** 0 sharp .. 1 a smooth ring, from the share of a spoke gap that passes during one exposure. */
function blurOf(speed: number, radius: number, spokes: number): number {
  const passed = ((Math.abs(speed) / radius) * EXPOSURE * spokes) / (2 * Math.PI);
  const t = Math.min(1, Math.max(0, (passed - 0.2) / 0.6));
  return t * t * (3 - 2 * t);
}

/** The wheel angle that turns this wheelbase as fast as the car does; a spinning car would ask for silly ones. */
function steerOf(car: TrafficCarState, spec: VehicleSpec, curvature: number): number {
  // Yaw is measured against the road, which turns too; + curvature is to the right.
  const yawRate = (car.yaw - car.prevYaw) / SIM_DT - curvature * car.speed;
  return Math.max(-MAX_STEER, Math.min(MAX_STEER, Math.atan((spec.wheelbase * yawRate) / Math.max(4, car.speed))));
}

/** Turning wheels of the cars nearby: one instanced mesh per design, however many cars there are. */
function createWheels({ scene }: GameContext, material: Material, max: number) {
  const { parts, scale } = TRAFFIC_MODELS['wheels']!;
  const fleets = new Map(
    Object.entries(DESIGNS).map(([name, [radius]]) => {
      const fleet = new WheelFleet(withBlurRing(parts.get(`wheel_${name}`)!, scale, BLUR[name]!), material, max * 4, scale, radius);
      fleet.mesh.name = `traffic-wheel-${name}`;
      fleet.mesh.layers.set(LAYER.DETAIL_NO_REFLECT);
      scene.add(fleet.mesh);
      return [name, fleet];
    }),
  );
  const car = new Matrix4();
  const wheelLook: Look = { paint: new Color(), wear: 0, brake: 0, seed: 0, signal: 0, damage: 0, lights: 1 };

  return {
    begin(): void {
      for (const fleet of fleets.values()) fleet.begin();
    },
    end(): void {
      for (const fleet of fleets.values()) fleet.end();
    },
    /** `at` is the point on the road under the middle of the car. */
    add(spec: VehicleSpec, at: Vector3, yaw: number, s: number, speed: number, steer: number, look: Look, fade: number): void {
      const { paint } = wheelLook;
      Object.assign(wheelLook, look, { paint });
      car.makeRotationY(yaw).setPosition(at);
      for (const wheel of spec.wheels) {
        const [x, , z] = wheel.position;
        const name = WHEELS[spec.name]![z < 0 ? 0 : 1];
        const [radius, width] = DESIGNS[name]!;
        // Outer faces look along +x in the model; the left ones are turned round, which also reverses their spin.
        const left = x < 0;
        const angle = (s % (2 * Math.PI * wheel.radius)) / wheel.radius;
        const aim = (wheel.steered ? steer : 0) + (left ? Math.PI : 0);
        const { spokes, cover, rim } = BLUR[name]!;
        paint.setRGB(blurOf(speed, wheel.radius, spokes), cover, rim);
        fleets.get(name)!.addWheel(car, wheelLook, fade, wheel.position, aim, left ? angle : -angle, wheel.width / width, wheel.radius / radius);
      }
    },
  };
}
