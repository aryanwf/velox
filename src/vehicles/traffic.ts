import { Color, Euler, Matrix4, Quaternion, Vector3, type Material } from 'three';
import { SIM_DT } from '../core/config';
import { drawCarsInView, RoadView } from '../core/inView';
import { LAYER } from '../core/stages';
import { lerpState, type FrameInfo, type GameContext, type OncomingVehicle, type ParkedVehicle, type TrafficCarState, type VehicleSpec, type WheelSpec, type WheelState } from '../core/types';
import { TRAFFIC_SPECS } from '../core/vehicleSpecs';
import { TRAFFIC_MODELS } from './assets/traffic';
import { createTrafficMaterials, Fleet, SIREN_STEADY, WheelFleet, withBlurRing, type BlurRing, type Look } from './trafficMaterial';

/** Metres from the player's car. */
const NEAR = 20;
/** Parked ones stand off to the side, and there are many of them. */
const NEAR_PARKED = 11;
/** Sideways distance from which a parked one counts as further away. */
const BESIDE = 20;
const MID = 65;
/** The most parked vehicles drawn at once. */
export const MAX_PARKED = 72;
/** The most vehicles drawn at once on a carriageway that nobody can reach. */
export const MAX_ONCOMING = 64;
/** World still lowers parked vehicles by this share of their clearance, from when they sagged on their pods. */
const PARKED_SAG = 0.7;
/** Half the distance over which two levels of detail fade into each other. */
const BLEND = 2;
/** Traffic further behind than this is not drawn. The player can look back, so it reaches as far as the simulation keeps it. */
const BEHIND = 95;

const CARS = [0x0b0c0e, 0x16191d, 0x3a3f44, 0x6d7276, 0x8f9394, 0xb9bab4, 0x12233a, 0x1d3a52, 0x5a1512, 0x2a3329, 0x4a3b2c];
/** Paint by type; anything else picks from CARS. */
const PAINT: Readonly<Record<string, readonly number[]>> = {
  sedan: [...CARS, 0xb9770f, 0xb9770f, 0xb9770f],
  van: [0xb4b5ae, 0x8f9394, 0x3a3f44, 0x16191d, 0x1d3a52, 0x5a1512, 0xa9a698],
  truck: [0x23405a, 0x5a1512, 0xa9a698, 0x2a3329, 0x16191d, 0x9a6212],
  police: [0x10292b],
  lorry: [0x7a1c18, 0x23405a, 0xa9a698, 0x16191d, 0x2a3329, 0x9a6212],
  coach: [0xb4b5ae, 0x1d3a52, 0x16191d, 0x5a1512, 0x3a3f44],
  pickup: [0x16191d, 0x5a1512, 0x3a3f44, 0x8f9394, 0x4a3b2c, 0x1d3a52, 0x2a3329],
  bus: [0x17424a, 0x9c9a8c, 0x5a1512, 0x1d3a52, 0x8a6414],
};
const FLASHES_PER_SECOND = 1.5;

/** Metres that no vehicle reaches beyond, from where its matrix puts it: the longest is a trailer behind its kingpin. */
export const TRAFFIC_REACH = 14;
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
  const view = new RoadView(space);
  const wheels = createWheels(ctx, view, materials.wheel, max);

  const createType = (spec: Pick<VehicleSpec, 'name' | 'hoverHeight' | 'wheelbase' | 'wheels'>) => {
    const { name } = spec;
    const model = TRAFFIC_MODELS[name];
    // Specs may be ahead of their models; such a type has weight 0 and never drives.
    if (!model) return null;
    const { parts, scale } = model;
    const fleet = (part: string, layer: number, material: Material) => {
      const f = new Fleet(parts.get(`${name}_${part}`)!, material, max, scale);
      drawCarsInView(f.mesh, view, TRAFFIC_REACH);
      f.mesh.name = `traffic-${name}-${part}`;
      f.mesh.layers.set(layer);
      scene.add(f.mesh);
      return f;
    };
    const near = fleet('0', LAYER.DETAIL_NO_REFLECT, materials.body);
    // A trailer has no windows.
    const glass = parts.has(`${name}_0_glass`) ? fleet('0_glass', LAYER.DETAIL_NO_REFLECT, materials.glass) : null;
    const mirrored = fleet('1', LAYER.REFLECTION_ONLY, materials.body);
    const middle = fleet('1', LAYER.SHARED, materials.body);
    const far = fleet('2', LAYER.SHARED, materials.body);
    return { spec, scale: new Vector3().setScalar(scale), paint: PAINT[name] ?? CARS, near, glass, mirrored, middle, far, all: [near, mirrored, middle, far, ...(glass ? [glass] : [])] };
  };
  type Type = NonNullable<ReturnType<typeof createType>>;
  const types = TRAFFIC_SPECS.map((spec) => {
    const pivot = (TRAILERS as Readonly<Record<string, { pivot: number }>>)[spec.name]?.pivot ?? 0;
    return createType({ ...spec, wheels: spec.wheels.map((w) => ({ ...w, position: [w.position[0], w.position[1], w.position[2] - pivot] as const })) });
  });
  const trailers = new Map(Object.entries(TRAILERS).map(([name, t]) => [name, { ...t, type: createType({ name: t.model, hoverHeight: 0, wheelbase: 0, wheels: t.wheels }) }]));
  const drawn = [...types, ...[...trailers.values()].map((t) => t.type)].filter((t) => t !== null);

  const patrol = types.find((type) => type?.spec.name === 'police');
  const prefersCalm = matchMedia('(prefers-reduced-motion: reduce)');
  /** For Look.siren. */
  const sirenOf = (level: number): number => {
    const { reducedMotion } = ctx.preferences;
    const calm = reducedMotion === 'on' || (reducedMotion === 'system' && prefersCalm.matches);
    return calm && level > 0 ? level + SIREN_STEADY : level;
  };

  const matrix = new Matrix4();
  const one = new Vector3(1, 1, 1);
  const rotation = new Quaternion();
  const euler = new Euler();
  const position = new Vector3();
  const look: Look = { paint: new Color(), wear: 0, brake: 0, seed: 0, signal: 0, damage: 0, lights: 1, head: 0, siren: 0 };

  /** Paint, dirt and plate, which a vehicle keeps for life. */
  function dress(type: Type, variant: number, damage: number): void {
    look.paint.set(type.paint[Math.floor(variant * type.paint.length)] ?? type.paint[0]!);
    look.wear = Math.min(1, 0.35 + 0.65 * fraction(variant * 17.3) + 0.5 * damage);
    look.damage = damage;
    look.seed = fraction(variant * 61.7);
    look.head = 0;
  }

  /** The body at `matrix`, in the level of detail for its distance, or in two of them while they fade. */
  function show(type: Type, distance: number, limit: number): void {
    const near = inside(distance, limit);
    const middle = inside(distance, MID);
    if (near > 0) {
      type.near.add(matrix, look, near);
      type.glass?.add(matrix, look, near);
      type.mirrored.add(matrix, look);
    }
    if (near < 1 && middle > 0) type.middle.add(matrix, look, near > 0 ? -near : middle);
    if (middle < 1) type.far.add(matrix, look, middle > 0 ? -middle : 1);
  }

  /** Leaves `position` where the wheels of a vehicle with no driver of its own are measured from, and draws its body, with a trailer straight behind it. */
  function showStraight(type: NonNullable<(typeof types)[number]>, x: number, y: number, z: number, yaw: number, distance: number, limit: number): void {
    const trailer = trailers.get(type.spec.name);
    const pivot = trailer?.pivot ?? 0;
    position.set(x + Math.sin(yaw) * pivot, y, z + Math.cos(yaw) * pivot);
    matrix.compose(position, rotation.setFromEuler(euler.set(0, yaw, 0, 'YXZ')), type.scale);
    show(type, distance, limit);
    if (!trailer?.type) return;
    matrix.compose(position, rotation, trailer.type.scale);
    show(trailer.type, distance, limit);
  }

  return (frame, parked, oncoming) => {
    for (const type of drawn) for (const fleet of type.all) fleet.begin();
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
      // A tractor and its trailer are both drawn from the kingpin. The road moves and tilts an instance about its origin,
      // so only a common origin keeps the two coupled in corners and on slopes.
      const trailer = trailers.get(type.spec.name);
      const pivot = trailer?.pivot ?? 0;
      matrix.compose(position.set(x + Math.sin(yaw) * pivot, bob, space.toZ(s) + Math.cos(yaw) * pivot), rotation.setFromEuler(euler), type.scale);

      dress(type, car.variant, car.damage);
      look.brake = car.brake;
      look.siren = sirenOf(car.siren ?? 0);
      const lit = fraction(frame.time * FLASHES_PER_SECOND + noise(car.id)) < 0.5;
      look.signal = !lit ? 0 : car.wrecked ? 3 : car.indicator < 0 ? 1 : car.indicator > 0 ? 2 : 0;
      look.lights = !car.wrecked ? 1 : noise(Math.floor(frame.time * 13) + car.id * 31) > 0.6 ? 0.9 : 0.06;

      const distance = distanceFrom(player, s);
      show(type, distance, NEAR);
      const curvature = ctx.track.curvature(s);
      if (distance < NEAR + BLEND) wheels.add(type.spec, position.setY(0), yaw, s, car.speed, steerOf(car, type.spec, curvature), look, inside(distance, NEAR));

      if (!trailer?.type) continue;
      const swing = yaw + (car.hinge ?? hingeOf(car, trailer.reach, curvature));
      position.y = bob * 0.5;
      matrix.compose(position, rotation.setFromEuler(euler.set(0, swing, -car.roll * 0.7, 'YXZ')), trailer.type.scale);
      // Measured to its nearest point: it is so long that the tail can be close when the kingpin is not.
      const kingpin = s - pivot;
      const gap = distanceFrom(player, Math.min(kingpin, Math.max(kingpin - trailer.length, player)));
      show(trailer.type, gap, NEAR);
      if (gap < NEAR + BLEND) wheels.add(trailer.type.spec, position.setY(0), swing, s, car.speed, 0, look, inside(gap, NEAR));
    }
    for (const car of frame.sim.rivals) {
      if (car.kind !== 'police' || !patrol) continue;
      const { s, x, yaw } = lerpState(car, frame.alpha);
      matrix.compose(position.set(x, car.bob, space.toZ(s)), rotation.setFromEuler(euler.set(car.pitch, yaw, -car.roll, 'YXZ')), one);
      dress(patrol, car.variant, car.damage);
      look.wear = Math.min(1, car.config.wear + 0.5 * car.damage);
      look.brake = car.brake;
      look.signal = 0;
      look.lights = look.head = car.wrecked ? 0 : 1;
      look.siren = car.wrecked ? 0 : sirenOf(car.siren ?? 1);
      // They come from behind, where a camera may be looking: no short cuts there.
      const distance = Math.abs(s - player);
      if (distance < NEAR + BLEND) wheels.addDriven(patrol.spec, matrix, car.wheels, car.speed, look, inside(distance, NEAR));
      matrix.scale(patrol.scale);
      show(patrol, distance, NEAR);
    }
    let standing = 0;
    for (const { s, x, y, yaw, type: index, variant } of parked) {
      const type = types[index];
      if (!type || s < player - BEHIND) continue;
      if (++standing > MAX_PARKED) break;
      dress(type, variant, 0);
      look.brake = look.signal = look.lights = look.siren = 0;
      // Those on a car park are far off to the side when the player passes them; at the kerb that makes no difference.
      const distance = Math.hypot(distanceFrom(player, s), Math.max(0, Math.abs(x - frame.sim.player.x) - BESIDE));
      showStraight(type, x, y + PARKED_SAG * type.spec.hoverHeight, space.toZ(s), yaw, distance, NEAR_PARKED);
      // Left as they were parked: each wheel at some angle, some with the steering turned.
      if (distance < NEAR_PARKED + BLEND) wheels.add(type.spec, position, yaw, variant * 9, 0, (fraction(variant * 7.7) - 0.5) * 0.5, look, inside(distance, NEAR_PARKED));
    }
    // Across a median: never close enough for the near model or turning wheels.
    for (let i = 0; i < Math.min(oncoming.length, MAX_ONCOMING); i++) {
      const { s, x, yaw, type: index, variant } = oncoming[i]!;
      const type = types[index];
      if (!type) continue;
      dress(type, variant, 0);
      look.brake = look.signal = look.siren = 0;
      look.lights = look.head = 1;
      showStraight(type, x, 0, space.toZ(s), yaw, Math.abs(s - player), -BLEND);
    }
    for (const type of drawn) for (const fleet of type.all) fleet.end();
    wheels.end();
  };
}

/** Radians per second, + to the left. Yaw is measured against the road, which turns too; + curvature is to the right. */
const turnRate = (car: TrafficCarState, curvature: number) => (car.yaw - car.prevYaw) / SIM_DT - curvature * car.speed;

/** The angle a trailer settles at in a steady turn, its axles following `reach` metres behind the kingpin. */
function hingeOf(car: TrafficCarState, reach: number, curvature: number): number {
  const yawRate = turnRate(car, curvature);
  return Math.max(-0.6, Math.min(0.6, -Math.atan((yawRate * reach) / Math.max(4, car.speed))));
}

const trailerWheels = (radius: number, width: number, track: number, axles: readonly number[]): WheelSpec[] =>
  axles.flatMap((z) => [-1, 1].map((side) => ({ position: [(side * track) / 2, radius, z] as const, radius, width, steered: false, driven: false })));

/** By tractor. Distances in metres: the kingpin from the middle of the vehicle, + is behind; axles and tail from the kingpin. */
const TRAILERS = {
  lorry: { model: 'trailer', pivot: -3.15, reach: 7.9, length: 11.15, wheels: trailerWheels(0.5, 0.385, 2.06, [6.6, 7.9, 9.2]) },
};

/** Which wheel each type wears, on the steered axle and on the others. Designs are in tools/blender/traffic/wheels.py. */
const WHEELS: Readonly<Record<string, readonly [steered: string, others: string]>> = {
  coupe: ['coupe', 'coupe'],
  van: ['van', 'van'],
  truck: ['heavy', 'dual'],
  sedan: ['sedan', 'sedan'],
  suv: ['suv', 'suv'],
  bus: ['heavy', 'dual'],
  police: ['coupe', 'coupe'],
  lorry: ['heavy', 'dual'],
  trailer: ['heavy', 'heavy'],
  coach: ['heavy', 'dual'],
  pickup: ['suv', 'suv'],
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
function steerOf(car: TrafficCarState, spec: Pick<VehicleSpec, 'wheelbase'>, curvature: number): number {
  const yawRate = turnRate(car, curvature);
  return Math.max(-MAX_STEER, Math.min(MAX_STEER, Math.atan((spec.wheelbase * yawRate) / Math.max(4, car.speed))));
}

type Wheeled = Pick<VehicleSpec, 'name' | 'wheels'>;

/** Turning wheels of the cars nearby: one instanced mesh per design, however many cars there are. */
function createWheels({ scene }: GameContext, view: RoadView, material: Material, max: number) {
  const { parts, scale } = TRAFFIC_MODELS['wheels']!;
  const fleets = new Map(
    Object.entries(DESIGNS).map(([name, [radius]]) => {
      const fleet = new WheelFleet(withBlurRing(parts.get(`wheel_${name}`)!, scale, BLUR[name]!), material, max * 6, scale, radius);
      drawCarsInView(fleet.mesh, view, TRAFFIC_REACH);
      fleet.mesh.name = `traffic-wheel-${name}`;
      fleet.mesh.layers.set(LAYER.DETAIL_NO_REFLECT);
      scene.add(fleet.mesh);
      return [name, fleet];
    }),
  );
  const car = new Matrix4();
  const wheelLook: Look = { paint: new Color(), wear: 0, brake: 0, seed: 0, signal: 0, damage: 0, lights: 1, head: 0, siren: 0 };
  const hub: [number, number, number] = [0, 0, 0];

  /** `angle` is how far the wheel has rolled forward; `steer` turns it to the left. */
  function put(name: string, { position: [x, y, z], radius, width }: WheelSpec, at: Matrix4, travel: number, angle: number, steer: number, speed: number, look: Look, fade: number): void {
    const [modelRadius, modelWidth] = DESIGNS[name]!;
    const { spokes, cover, rim } = BLUR[name]!;
    const { paint } = wheelLook;
    Object.assign(wheelLook, look, { paint });
    paint.setRGB(blurOf(speed, radius, spokes), cover, rim);
    // Outer faces look along +x in the model; the left ones are turned round, which also reverses their spin.
    const left = x < 0;
    hub[0] = x;
    hub[1] = y + travel;
    hub[2] = z;
    fleets.get(name)!.addWheel(at, wheelLook, fade, hub, steer + (left ? Math.PI : 0), left ? angle : -angle, width / modelWidth, radius / modelRadius);
  }
  const designOf = (spec: Wheeled, wheel: WheelSpec) => WHEELS[spec.name]![wheel.steered ? 0 : 1];

  return {
    begin(): void {
      for (const fleet of fleets.values()) fleet.begin();
    },
    end(): void {
      for (const fleet of fleets.values()) fleet.end();
    },
    /** Rolling as fast as the road goes by. `at` is the point on the road under the middle of the car. */
    add(spec: Wheeled, at: Vector3, yaw: number, s: number, speed: number, steer: number, look: Look, fade: number): void {
      car.makeRotationY(yaw).setPosition(at);
      for (const wheel of spec.wheels) {
        put(designOf(spec, wheel), wheel, car, 0, (s % (2 * Math.PI * wheel.radius)) / wheel.radius, wheel.steered ? steer : 0, speed, look, fade);
      }
    },
    /** Wheels with physics of their own. They hang on the body, which stands at `body`. */
    addDriven(spec: Wheeled, body: Matrix4, states: readonly WheelState[], speed: number, look: Look, fade: number): void {
      spec.wheels.forEach((wheel, i) => {
        const { travel, spin, steer } = states[i]!;
        put(designOf(spec, wheel), wheel, body, travel, spin % (2 * Math.PI), -steer, speed, look, fade);
      });
    },
  };
}
