import { Color, Euler, Matrix4, Quaternion, Vector3, type Material } from 'three';
import { SIM_DT } from '../core/config';
import { drawCarsInView, RoadView } from '../core/inView';
import { LAYER } from '../core/stages';
import { lerpState, type FrameInfo, type GameContext, type OncomingVehicle, type ParkedVehicle, type TrafficCarState, type VehicleSpec, type WheelSpec, type WheelState } from '../core/types';
import { TRAFFIC_SPECS } from '../core/vehicleSpecs';
import { TRAFFIC_MODELS } from './assets/traffic';
import { createTrafficMaterials, Fleet, SIREN_STEADY, WheelFleet, withBlurRing, type BlurRing, type Look } from './trafficMaterial';
import { FIRMS, firmOf, firmSeed, LIVERIES } from './liveries';
import { inBend, partsOf, reachOf, STYLE, withParts, type Style } from './trafficParts';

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

/** Mostly sober, with something cheerful about every third car. */
const CARS = [
  0x0b0c0e, 0x16191d, 0x3a3f44, 0x6d7276, 0x8f9394, 0xb9bab4, 0xd9dad5, 0x12233a, 0x1d3a52, 0x5a1512, 0x2a3329,
  0xa81d17, 0x1a5aa6, 0x1c7a50, 0xc96a12, 0xd8ae1c, 0x1f8f8c,
];
/** Paint by type; anything else picks from CARS. */
const PAINT: Readonly<Record<string, readonly number[]>> = {
  van: [0xd9dad5, 0xb4b5ae, 0x8f9394, 0x3a3f44, 0x1d3a52, 0x5a1512, 0x1a5aa6, 0xa81d17, 0xd8ae1c, 0x1c7a50],
  truck: [0x23405a, 0x5a1512, 0xa9a698, 0x2a3329, 0x9a6212, 0x1a5aa6, 0xa81d17, 0x1c7a50],
  police: [0x10292b],
  lorry: [0x7a1c18, 0x23405a, 0xa9a698, 0x16191d, 0x1c6a48, 0x9a6212, 0x1a5aa6],
  coach: [0xb4b5ae, 0x1d3a52, 0x5a1512, 0x3a3f44, 0x1f8f8c, 0xa81d17],
  pickup: [0x16191d, 0x5a1512, 0x8f9394, 0x4a3b2c, 0x1a5aa6, 0x2a3329, 0xa81d17, 0xc96a12],
  bus: [0x17424a, 0x9c9a8c, 0x8a1f1a, 0x1d3a52, 0xa87a14, 0x1c6a48],
  taxi: [0xe8a50c, 0xf0b814],
  icecream: [0xf09ab0, 0x8fd6bc, 0x97c6ea, 0xc3addf],
  towtruck: [0xd9741a, 0xd8ae1c, 0xa81d17, 0x1a5aa6],
  // Faded by many summers.
  rustbucket: [0x64807a, 0x9a8656, 0x66799a, 0x94594a, 0x7d8a5c],
  tuner: [0x5b18b8, 0x0fb4c4, 0xd0176a, 0x74d012, 0xf06a06, 0x1430d8, 0xe6e8ee],
  canoecar: [0x2a4a36, 0x8f9394, 0x1d3a52, 0xd9dad5, 0x4a3b2c, 0x1a5aa6],
  mattresscar: [0x6d7276, 0x16191d, 0x5a1512, 0x1d3a52, 0x8f9394, 0x9a8656],
  camper: [0xe8e6dc, 0xd9dad5, 0xcfc8b4, 0xb9bab4],
};
/** Types drawn as another one's body in a style of their own; see trafficParts.ts. */
const STYLES: Readonly<Record<string, { readonly body: string; readonly style: Style; readonly grime?: number; readonly drop?: number }>> = {
  // Who sells from their car keeps it clean.
  taxi: { body: 'sedan', style: STYLE.taxi, grime: 0.4 },
  icecream: { body: 'van', style: STYLE.icecream, grime: 0.2 },
  towtruck: { body: 'pickup', style: STYLE.towtruck },
  rustbucket: { body: 'sedan', style: STYLE.rust, grime: 3 },
  parcelvan: { body: 'van', style: STYLE.parcel, grime: 0.5 },
  // Sits lower, and is kept clean.
  tuner: { body: 'coupe', style: STYLE.tuner, grime: 0.15, drop: 0.035 },
  canoecar: { body: 'suv', style: STYLE.canoe, grime: 1.5 },
  mattresscar: { body: 'sedan', style: STYLE.mattress, grime: 1.5 },
  camper: { body: 'van', style: STYLE.camper, grime: 0.6 },
};
/**
 * The car on a tow truck's lift. Metres along the combination from its middle, + is behind, to the truck and to the
 * car; `lift` is how high its front wheels hang.
 */
const TOWS: Readonly<Record<string, { readonly truck: number; readonly car: number; readonly lift: number; readonly cars: readonly string[] }>> = {
  towtruck: { truck: -2.5, car: 2.77, lift: 0.2, cars: ['rustbucket', 'coupe'] },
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
/** `pause` comes after the fleets of each type: all of them together take long enough to hold up the loading screen. */
export async function createTraffic(ctx: GameContext, maxDriving: number, pause: () => Promise<void> = () => Promise.resolve()): Promise<(frame: FrameInfo, parked: readonly ParkedVehicle[], oncoming: readonly OncomingVehicle[]) => void> {
  const max = maxDriving + MAX_PARKED + MAX_ONCOMING;
  const { scene, space } = ctx;
  const materials = createTrafficMaterials(ctx);
  const view = new RoadView(space);
  const wheels = createWheels(ctx, view, materials.wheel, max);

  const towed = new Set(Object.values(TOWS).flatMap((tow) => tow.cars.map((name) => STYLES[name]?.body ?? name)));
  /** One set of fleets per body, which all the styles of it share. */
  const createBody = (name: string) => {
    const model = TRAFFIC_MODELS[name];
    // Specs may be ahead of their models; such a type has weight 0 and never drives.
    if (!model) return null;
    const { parts } = model;
    const extras = [0, 1, 2].map((level) => partsOf(name, level));
    const scale = Math.max(model.scale, 1.001 * Math.max(...extras.map(reachOf)));
    const fleet = (part: string, level: number | null, layer: number, material: Material, geometry = parts.get(`${name}_${part}`)!) => {
      const own = level === null ? [] : extras[level]!;
      const source = own.length > 0 || scale > model.scale ? withParts(geometry, model.scale, scale, own) : geometry;
      const f = new Fleet(source, material, towed.has(name) ? 2 * max : max, scale);
      drawCarsInView(f.mesh, view, TRAFFIC_REACH);
      f.mesh.name = `traffic-${name}-${part}`;
      f.mesh.layers.set(layer);
      scene.add(f.mesh);
      return f;
    };
    const near = fleet('0', 0, LAYER.DETAIL_NO_REFLECT, materials.body);
    // A trailer has no windows.
    const glass = parts.has(`${name}_0_glass`) ? fleet('0_glass', null, LAYER.DETAIL_NO_REFLECT, materials.glass) : null;
    const mirrored = fleet('1', 1, LAYER.REFLECTION_ONLY, materials.body);
    // The same vertex data as in the mirror.
    const middle = new Fleet(mirrored.mesh.geometry, materials.body, towed.has(name) ? 2 * max : max, scale);
    drawCarsInView(middle.mesh, view, TRAFFIC_REACH);
    middle.mesh.name = `traffic-${name}-1`;
    middle.mesh.layers.set(LAYER.SHARED);
    scene.add(middle.mesh);
    const far = fleet('2', 2, LAYER.SHARED, materials.body);
    return { scale: new Vector3().setScalar(scale), near, glass, mirrored, middle, far, all: [near, mirrored, middle, far, ...(glass ? [glass] : [])] };
  };
  const bodies = new Map<string, ReturnType<typeof createBody>>();
  /** `spec` names the type and gives the wheels of its body. */
  const createType = (spec: Pick<VehicleSpec, 'name' | 'hoverHeight' | 'wheelbase' | 'wheels'>, of = spec.name) => {
    const { body: name = of, style = STYLE.plain, grime = 1, drop = 0 } = STYLES[of] ?? {};
    if (!bodies.has(name)) bodies.set(name, createBody(name));
    const body = bodies.get(name);
    return body ? { ...body, spec: { ...spec, name }, name: of, style, grime, drop, paint: PAINT[of] ?? CARS } : null;
  };
  type Type = NonNullable<ReturnType<typeof createType>>;
  const types: (Type | null)[] = [];
  for (const spec of TRAFFIC_SPECS) {
    const body = TRAFFIC_SPECS.find((other) => other.name === STYLES[spec.name]?.body) ?? spec;
    const pivot = (TRAILERS as Readonly<Record<string, { pivot: number }>>)[spec.name]?.pivot ?? 0;
    types.push(createType({ ...body, wheels: body.wheels.map((w) => ({ ...w, position: [w.position[0], w.position[1], w.position[2] - pivot] as const })) }, spec.name));
    await pause();
  }
  const trailers = new Map(Object.entries(TRAILERS).map(([name, t]) => [name, { ...t, type: createType({ name: t.model, hoverHeight: 0, wheelbase: 0, wheels: t.wheels }) }]));
  const drawn = [...bodies.values()].filter((body) => body !== null);
  const tows = new Map(
    Object.entries(TOWS).map(([name, tow]) => [
      name,
      {
        ...tow,
        cars: tow.cars.map((car) => {
          const type = types[TRAFFIC_SPECS.findIndex((spec) => spec.name === car)]!;
          const [front, , rear] = type.spec.wheels;
          return { type, front: front!.position[2], rear: rear!.position[2], radius: front!.radius };
        }),
      },
    ]),
  );
  /** Where along the road a type's own body is drawn from, from the middle of the vehicle, + behind. */
  const offsetOf = (type: Type) => trailers.get(type.name)?.pivot ?? tows.get(type.name)?.truck ?? 0;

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
  const look: Look = { paint: new Color(), wear: 0, brake: 0, seed: 0, signal: 0, damage: 0, lights: 1, head: 0, siren: 0, style: STYLE.plain };

  const lifted = new Vector3();
  const hung = new Vector3();
  const lean = new Euler();
  const bend = { x: 0, s: 0, turn: 0 };
  const body = new Matrix4();
  const truck = new Matrix4();
  const dragged: WheelState[] = Array.from({ length: 4 }, () => ({ steer: 0, spin: 0, travel: 0, camber: 0, slip: 0, load: 0, brakeHeat: 0 }));

  /**
   * The car on the lift of a tow truck, whose own origin is at `from` with the attitude `attitude`. Its front wheels
   * hang where the lift is, through the truck's roll, pitch and bob, and its rear wheels roll on the road. Its lamps
   * follow the truck's. Leaves `look` as the towed car's.
   */
  function showTowed(tow: NonNullable<ReturnType<typeof tows.get>>, from: Vector3, attitude: Euler, s: number, variant: number, speed: number, distance: number, limit: number): void {
    const { type, front, rear, radius } = tow.cars[Math.floor(fraction(variant * 29.3) * tow.cars.length)]!;
    const behind = tow.car - tow.truck;
    lifted.set(0, radius + tow.lift, behind + front).applyMatrix4(truck.compose(from, rotation.setFromEuler(attitude), one));
    inBend(from.x, lifted.x - from.x, from.z - lifted.z, ctx.track.curvature(s), bend);
    const pitch = Math.atan((lifted.y - radius) / (rear - front));
    const yaw = attitude.y + bend.turn;
    // The axle in the cradle leans with the truck, the other one not at all.
    lean.set(pitch, yaw, attitude.z / 2, 'YXZ');
    // From the lifted front axle to the car's own origin.
    hung.set(0, -radius, -front).applyEuler(lean);
    body.makeRotationFromEuler(lean).setPosition(bend.x + hung.x, lifted.y + hung.y, from.z - bend.s + hung.z);
    dress(type, fraction(variant * 29.3 * tow.cars.length), look.damage);
    look.siren = 0;
    matrix.copy(body).scale(type.scale);
    show(type, distance, limit);
    if (distance >= limit + BLEND) return;
    const { wheels: axles } = type.spec;
    for (let i = 0; i < axles.length; i++) {
      const wheel = axles[i]!;
      dragged[i]!.spin = wheel.steered ? 0 : (s % (2 * Math.PI * wheel.radius)) / wheel.radius;
    }
    wheels.addDriven(type.spec, body, dragged, speed, look, inside(distance, limit));
  }

  /** Paint, dirt and plate, which a vehicle keeps for life. */
  function dress(type: Type, variant: number, damage: number): void {
    look.paint.set(type.paint[Math.floor(variant * type.paint.length)] ?? type.paint[0]!);
    look.wear = Math.min(1, (0.35 + 0.65 * fraction(variant * 17.3)) * type.grime + 0.5 * damage);
    look.damage = damage;
    look.seed = fraction(variant * 61.7);
    look.head = 0;
    look.style = type.style;
    const livery = LIVERIES[type.name];
    const firm = livery ? firmOf(livery, variant) : -1;
    if (firm < 0) return;
    if (livery!.repaint) look.paint.set(FIRMS[firm]!.paint);
    look.style = livery!.style;
    look.seed = firmSeed(firm, variant);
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

  /**
   * Leaves `position` where the wheels of a vehicle with no driver of its own are measured from, and draws its body, with
   * a trailer straight behind it, or a car on its lift.
   */
  function showStraight(type: Type, x: number, y: number, z: number, yaw: number, s: number, variant: number, distance: number, limit: number): void {
    const trailer = trailers.get(type.name);
    const pivot = offsetOf(type);
    const tow = tows.get(type.name);
    position.set(x + Math.sin(yaw) * pivot, y, z + Math.cos(yaw) * pivot);
    euler.set(0, yaw, 0, 'YXZ');
    if (tow) {
      const { head } = look;
      showTowed(tow, position, euler, s, variant, 0, distance, limit);
      dress(type, variant, 0);
      look.head = head;
    }
    position.y -= type.drop;
    matrix.compose(position, rotation.setFromEuler(euler), type.scale);
    position.y += type.drop;
    show(type, distance, limit);
    if (!trailer?.type) return;
    matrix.compose(position, rotation, trailer.type.scale);
    show(trailer.type, distance, limit);
  }

  return (frame, parked, oncoming) => {
    for (const { all } of drawn) for (const fleet of all) fleet.begin();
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
      const trailer = trailers.get(type.name);
      const tow = tows.get(type.name);
      const pivot = offsetOf(type);
      matrix.compose(position.set(x + Math.sin(yaw) * pivot, bob - type.drop, space.toZ(s) + Math.cos(yaw) * pivot), rotation.setFromEuler(euler), type.scale);

      dress(type, car.variant, car.damage);
      // Brake lights are on or off: a gentle dab has to show as well.
      look.brake = car.brake > 0.08 ? Math.max(0.65, car.brake) : 0;
      // Headlights flashed in anger.
      look.head = car.flash && fraction(car.flash * 3.5) > 0.35 ? 1 : 0;
      // A tow truck at work has its amber light on.
      look.siren = sirenOf(tow && !car.wrecked ? 1 : (car.siren ?? 0));
      const lit = fraction(frame.time * FLASHES_PER_SECOND + noise(car.id)) < 0.5;
      look.signal = !lit ? 0 : car.wrecked || car.hazard ? 3 : car.indicator < 0 ? 1 : car.indicator > 0 ? 2 : 0;
      look.lights = !car.wrecked ? 1 : noise(Math.floor(frame.time * 13) + car.id * 31) > 0.6 ? 0.9 : 0.06;

      const distance = distanceFrom(player, tow ? s - pivot : s);
      show(type, distance, NEAR);
      const curvature = ctx.track.curvature(s);
      if (distance < NEAR + BLEND) wheels.add(type.spec, position.setY(0), yaw, s, car.speed, steerOf(car, type.spec, curvature), look, inside(distance, NEAR));
      if (tow) {
        position.set(x + Math.sin(yaw) * pivot, bob, space.toZ(s) + Math.cos(yaw) * pivot);
        showTowed(tow, position, euler.set(car.pitch - 0.010 * car.brake, yaw, -car.roll, 'YXZ'), s, car.variant, car.speed, distanceFrom(player, s - tow.car), NEAR);
      }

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
    for (const { s, x, y, yaw, type: index, variant, hazard } of parked) {
      const type = types[index];
      if (!type || s < player - BEHIND) continue;
      if (++standing > MAX_PARKED) break;
      dress(type, variant, 0);
      look.brake = look.signal = look.lights = look.siren = 0;
      // Hazard lights have their own battery.
      if (hazard && fraction(frame.time * FLASHES_PER_SECOND) < 0.5) look.signal = 3;
      // Those on a car park are far off to the side when the player passes them; at the kerb that makes no difference.
      const distance = Math.hypot(distanceFrom(player, s), Math.max(0, Math.abs(x - frame.sim.player.x) - BESIDE));
      showStraight(type, x, y + PARKED_SAG * type.spec.hoverHeight, space.toZ(s), yaw, s, variant, distance, NEAR_PARKED);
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
      showStraight(type, x, 0, space.toZ(s), yaw, s, variant, Math.abs(s - player), -BLEND);
    }
    for (const { all } of drawn) for (const fleet of all) fleet.end();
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
  const wheelLook: Look = { paint: new Color(), wear: 0, brake: 0, seed: 0, signal: 0, damage: 0, lights: 1, head: 0, siren: 0, style: STYLE.plain };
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
