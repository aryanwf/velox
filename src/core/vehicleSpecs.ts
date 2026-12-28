import type { AttachPoint, Vec3, VehicleSpec, WheelSpec } from './types';
import type { VehicleModelId } from './vehicleConfig';

interface Axle {
  /** Distance of the axle from the middle of the car; - is ahead. */
  readonly z: number;
  /** Between the middles of the tyres. */
  readonly track: number;
  readonly radius: number;
  readonly width: number;
  readonly driven: boolean;
}

interface Layout {
  readonly name: string;
  readonly length: number;
  readonly width: number;
  readonly height: number;
  readonly clearance: number;
  readonly mass: number;
  readonly front: Axle;
  readonly rear: Axle;
  /** Height of the centre of gravity, and the share of the weight on the front axle. */
  readonly cog: readonly [height: number, front: number];
}

/** Everything that follows from the axles is worked out here, so it cannot disagree. */
function car({ name, length, width, height, clearance, mass, front, rear, cog }: Layout): VehicleSpec {
  const wheel = (a: Axle, side: number, steered: boolean): WheelSpec => ({
    position: [(side * a.track) / 2, a.radius, a.z],
    radius: a.radius,
    width: a.width,
    steered,
    driven: a.driven,
  });
  const wheels = [wheel(front, -1, true), wheel(front, 1, true), wheel(rear, -1, false), wheel(rear, 1, false)];
  const wheelbase = rear.z - front.z;
  return {
    name, length, width, height, mass, wheels, wheelbase,
    hoverHeight: clearance,
    trackFront: front.track,
    trackRear: rear.track,
    centreOfGravity: [0, cog[0], rear.z - wheelbase * cog[1]],
    pods: wheels.map((w) => w.position),
    thrusters: [],
  };
}

const axle = (z: number, track: number, radius: number, width: number, driven: boolean): Axle => ({ z, track, radius, width, driven });

/** Playable cars. Sizes are shared by game (physics, hit boxes) and vehicles (models have to fit). */
export const PLAYER_SPECS: Readonly<Record<VehicleModelId, VehicleSpec>> = {
  /** Mid-engined supercar. */
  h7: {
    ...car({ name: 'h7', length: 4.6, width: 2, height: 1.18, clearance: 0.11, mass: 1420, front: axle(-1.4, 1.7, 0.335, 0.255, false), rear: axle(1.3, 1.63, 0.355, 0.325, true), cog: [0.45, 0.42] }),
    // The hover physics is tuned to these; `wheels` is what counts from now on.
    pods: [[-0.69, 0.38, -1.75], [0.69, 0.38, -1.75], [-0.76, 0.38, 1.77], [0.76, 0.38, 1.77]],
  },
  /** Compact rally hatch with four driven wheels. */
  hatch: car({ name: 'hatch', length: 4.08, width: 1.86, height: 1.53, clearance: 0.17, mass: 1180, front: axle(-1.22, 1.6, 0.32, 0.225, true), rear: axle(1.24, 1.6, 0.32, 0.225, true), cog: [0.5, 0.56] }),
  muscle: car({ name: 'muscle', length: 4.85, width: 1.95, height: 1.33, clearance: 0.14, mass: 1720, front: axle(-1.45, 1.62, 0.345, 0.255, false), rear: axle(1.35, 1.62, 0.355, 0.305, true), cog: [0.54, 0.54] }),
  rally: car({ name: 'rally', length: 4.55, width: 1.87, height: 1.47, clearance: 0.16, mass: 1480, front: axle(-1.37, 1.6, 0.33, 0.245, true), rear: axle(1.3, 1.6, 0.33, 0.245, true), cog: [0.52, 0.57] }),
  gt: car({ name: 'gt', length: 4.65, width: 1.94, height: 1.28, clearance: 0.12, mass: 1590, front: axle(-1.42, 1.66, 0.345, 0.265, false), rear: axle(1.28, 1.63, 0.355, 0.305, true), cog: [0.48, 0.49] }),
  hyper: car({ name: 'hyper', length: 4.72, width: 2.04, height: 1.12, clearance: 0.09, mass: 1360, front: axle(-1.44, 1.73, 0.345, 0.265, true), rear: axle(1.31, 1.67, 0.36, 0.345, true), cog: [0.42, 0.43] }),
};

export const HERO_SPEC: VehicleSpec = PLAYER_SPECS.h7;

/** Rest positions of the first car's named points, in vehicle space. */
export const HERO_ATTACH: Readonly<Record<AttachPoint, Vec3>> = {
  exhaust_L: [-0.515, 0.428, 2.3],
  exhaust_R: [0.515, 0.428, 2.3],
  thruster_L: [-0.515, 0.428, 2.3],
  thruster_R: [0.515, 0.428, 2.3],
  wheel_FL: HERO_SPEC.wheels[0]!.position,
  wheel_FR: HERO_SPEC.wheels[1]!.position,
  wheel_RL: HERO_SPEC.wheels[2]!.position,
  wheel_RR: HERO_SPEC.wheels[3]!.position,
  cockpit: [-0.3, 1.01, 0.18],
  head_L: [-0.6, 0.51, -2.12],
  head_R: [0.6, 0.51, -2.12],
  tail_L: [-0.72, 0.7, 2.15],
  tail_R: [0.72, 0.7, 2.15],
  spark_FL: [-0.85, 0.3, -2.15],
  spark_FR: [0.85, 0.3, -2.15],
  spark_RL: [-0.92, 0.35, 2.15],
  spark_RR: [0.92, 0.35, 2.15],
  spark_L: [-0.98, 0.3, 0],
  spark_R: [0.98, 0.3, 0],
};

const wheelPoints = (model: VehicleModelId) => {
  const [fl, fr, rl, rr] = PLAYER_SPECS[model].wheels;
  return { wheel_FL: fl!.position, wheel_FR: fr!.position, wheel_RL: rl!.position, wheel_RR: rr!.position };
};

/** Named points of every car that has a model. */
export const PLAYER_ATTACH: Readonly<Record<'h7' | 'hatch' | 'muscle' | 'rally' | 'gt' | 'hyper', Readonly<Record<AttachPoint, Vec3>>>> = {
  h7: HERO_ATTACH,
  hatch: {
    ...wheelPoints('hatch'),
    exhaust_L: [0.36, 0.335, 2.05],
    exhaust_R: [0.36, 0.335, 2.05],
    thruster_L: [0.36, 0.335, 2.05],
    thruster_R: [0.36, 0.335, 2.05],
    cockpit: [-0.33, 1.165, 0.36],
    head_L: [-0.4, 0.87, -1.99],
    head_R: [0.4, 0.87, -1.99],
    tail_L: [-0.6, 0.8, 1.93],
    tail_R: [0.6, 0.8, 1.93],
    spark_FL: [-0.72, 0.35, -2.05],
    spark_FR: [0.72, 0.35, -2.05],
    spark_RL: [-0.74, 0.45, 2],
    spark_RR: [0.74, 0.45, 2],
    spark_L: [-0.9, 0.35, 0],
    spark_R: [0.9, 0.35, 0],
  },
  muscle: {
    ...wheelPoints('muscle'),
    exhaust_L: [-0.5, 0.318, 2.41],
    exhaust_R: [0.5, 0.318, 2.41],
    thruster_L: [-0.5, 0.318, 2.41],
    thruster_R: [0.5, 0.318, 2.41],
    cockpit: [-0.36, 1.125, 0.38],
    head_L: [-0.67, 0.69, -2.33],
    head_R: [0.67, 0.69, -2.33],
    tail_L: [-0.67, 0.78, 2.31],
    tail_R: [0.67, 0.78, 2.31],
    spark_FL: [-0.85, 0.32, -2.2],
    spark_FR: [0.85, 0.32, -2.2],
    spark_RL: [-0.87, 0.42, 2.25],
    spark_RR: [0.87, 0.42, 2.25],
    spark_L: [-0.93, 0.3, 0],
    spark_R: [0.93, 0.3, 0],
  },
  rally: {
    ...wheelPoints('rally'),
    exhaust_L: [0.47, 0.315, 2.27],
    exhaust_R: [0.47, 0.315, 2.27],
    thruster_L: [0.47, 0.315, 2.27],
    thruster_R: [0.47, 0.315, 2.27],
    cockpit: [-0.35, 1.16, 0.26],
    head_L: [-0.55, 0.66, -2.1],
    head_R: [0.55, 0.66, -2.1],
    tail_L: [-0.67, 0.8, 2.13],
    tail_R: [0.67, 0.8, 2.13],
    spark_FL: [-0.78, 0.3, -2.05],
    spark_FR: [0.78, 0.3, -2.05],
    spark_RL: [-0.8, 0.38, 2.15],
    spark_RR: [0.8, 0.38, 2.15],
    spark_L: [-0.89, 0.3, 0],
    spark_R: [0.89, 0.3, 0],
  },
  gt: {
    ...wheelPoints('gt'),
    exhaust_L: [-0.55, 0.305, 2.24],
    exhaust_R: [0.55, 0.305, 2.24],
    thruster_L: [-0.55, 0.305, 2.24],
    thruster_R: [0.55, 0.305, 2.24],
    cockpit: [-0.36, 1.055, 0.4],
    head_L: [-0.56, 0.58, -2.07],
    head_R: [0.56, 0.58, -2.07],
    tail_L: [-0.7, 0.72, 2.1],
    tail_R: [0.7, 0.72, 2.1],
    spark_FL: [-0.78, 0.26, -2.05],
    spark_FR: [0.78, 0.26, -2.05],
    spark_RL: [-0.82, 0.34, 2.15],
    spark_RR: [0.82, 0.34, 2.15],
    spark_L: [-0.92, 0.26, 0],
    spark_R: [0.92, 0.26, 0],
  },
  hyper: {
    ...wheelPoints('hyper'),
    exhaust_L: [-0.072, 0.455, 2.29],
    exhaust_R: [0.072, 0.455, 2.29],
    thruster_L: [-0.072, 0.455, 2.29],
    thruster_R: [0.072, 0.455, 2.29],
    cockpit: [-0.31, 0.945, 0.07],
    head_L: [-0.65, 0.44, -2.05],
    head_R: [0.65, 0.44, -2.05],
    tail_L: [-0.72, 0.71, 2.12],
    tail_R: [0.72, 0.71, 2.12],
    spark_FL: [-0.8, 0.2, -2.05],
    spark_FR: [0.8, 0.2, -2.05],
    spark_RL: [-0.85, 0.32, 2.15],
    spark_RR: [0.85, 0.32, 2.15],
    spark_L: [-0.95, 0.2, 0],
    spark_R: [0.95, 0.2, 0],
  },
};

export const TRAFFIC_SPECS: readonly VehicleSpec[] = [
  car({ name: 'coupe', length: 4.6, width: 1.9, height: 1.32, clearance: 0.13, mass: 1450, front: axle(-1.4, 1.62, 0.34, 0.245, false), rear: axle(1.35, 1.6, 0.34, 0.265, true), cog: [0.5, 0.53] }),
  car({ name: 'van', length: 5.4, width: 2.05, height: 2.45, clearance: 0.19, mass: 2100, front: axle(-1.8, 1.74, 0.355, 0.225, true), rear: axle(1.6, 1.72, 0.355, 0.225, false), cog: [0.85, 0.56] }),
  car({ name: 'truck', length: 8.5, width: 2.5, height: 3.5, clearance: 0.3, mass: 7500, front: axle(-3.05, 2.1, 0.48, 0.28, false), rear: axle(1.95, 1.86, 0.48, 0.58, true), cog: [1.3, 0.4] }),
  car({ name: 'sedan', length: 4.9, width: 1.95, height: 1.48, clearance: 0.15, mass: 1650, front: axle(-1.5, 1.64, 0.34, 0.235, false), rear: axle(1.4, 1.64, 0.34, 0.235, true), cog: [0.55, 0.52] }),
  car({ name: 'suv', length: 4.8, width: 2, height: 1.75, clearance: 0.2, mass: 1950, front: axle(-1.44, 1.68, 0.375, 0.255, true), rear: axle(1.4, 1.68, 0.375, 0.255, true), cog: [0.68, 0.53] }),
  car({ name: 'bus', length: 11, width: 2.55, height: 3.2, clearance: 0.27, mass: 11000, front: axle(-2.95, 2.14, 0.49, 0.29, false), rear: axle(2.85, 1.88, 0.49, 0.6, true), cog: [1.2, 0.36] }),
  // Weight 0 for good: police never drives as ordinary traffic. The height includes the light bar.
  car({ name: 'police', length: 5.1, width: 2, height: 1.55, clearance: 0.15, mass: 1850, front: axle(-1.55, 1.7, 0.35, 0.255, true), rear: axle(1.5, 1.7, 0.35, 0.255, true), cog: [0.55, 0.54] }),
  // The lorry is tractor and trailer together; its wheels are the tractor's.
  car({ name: 'lorry', length: 16, width: 2.55, height: 4, clearance: 0.28, mass: 26000, front: axle(-6.55, 2.08, 0.5, 0.31, false), rear: axle(-2.85, 1.86, 0.5, 0.58, true), cog: [1.6, 0.35] }),
  car({ name: 'coach', length: 12, width: 2.55, height: 3.7, clearance: 0.3, mass: 14000, front: axle(-3.3, 2.1, 0.5, 0.3, false), rear: axle(2.9, 1.86, 0.5, 0.58, true), cog: [1.4, 0.38] }),
  car({ name: 'pickup', length: 5.4, width: 1.98, height: 1.85, clearance: 0.23, mass: 2300, front: axle(-1.75, 1.68, 0.39, 0.265, true), rear: axle(1.65, 1.68, 0.39, 0.265, true), cog: [0.75, 0.56] }),
  // Saloon, van and pickup in other clothes. The height takes in what stands on the roof.
  car({ name: 'taxi', length: 4.9, width: 1.95, height: 1.75, clearance: 0.15, mass: 1700, front: axle(-1.5, 1.64, 0.34, 0.235, false), rear: axle(1.4, 1.64, 0.34, 0.235, true), cog: [0.55, 0.52] }),
  car({ name: 'icecream', length: 5.4, width: 2.05, height: 4.07, clearance: 0.19, mass: 2500, front: axle(-1.8, 1.74, 0.355, 0.225, true), rear: axle(1.6, 1.72, 0.355, 0.225, false), cog: [0.95, 0.56] }),
  // Pickup and the car on its lift as one; the wheels are the pickup's front ones and the other car's rear ones.
  car({ name: 'towtruck', length: 10.4, width: 2, height: 2.25, clearance: 0.23, mass: 3900, front: axle(-4.25, 1.68, 0.39, 0.265, true), rear: axle(4.15, 1.64, 0.34, 0.265, true), cog: [0.75, 0.45] }),
  car({ name: 'rustbucket', length: 4.9, width: 1.95, height: 1.48, clearance: 0.15, mass: 1500, front: axle(-1.5, 1.64, 0.34, 0.235, false), rear: axle(1.4, 1.64, 0.34, 0.235, true), cog: [0.55, 0.52] }),
  // Van, coupe, SUV and saloon with something of their own.
  car({ name: 'parcelvan', length: 5.4, width: 2.05, height: 3.24, clearance: 0.19, mass: 2300, front: axle(-1.8, 1.74, 0.355, 0.225, true), rear: axle(1.6, 1.72, 0.355, 0.225, false), cog: [0.9, 0.56] }),
  car({ name: 'tuner', length: 4.65, width: 1.9, height: 1.36, clearance: 0.1, mass: 1400, front: axle(-1.4, 1.62, 0.34, 0.245, false), rear: axle(1.35, 1.6, 0.34, 0.265, true), cog: [0.48, 0.53] }),
  car({ name: 'canoecar', length: 4.8, width: 2, height: 2.38, clearance: 0.2, mass: 2000, front: axle(-1.44, 1.68, 0.375, 0.255, true), rear: axle(1.4, 1.68, 0.375, 0.255, true), cog: [0.74, 0.53] }),
  car({ name: 'mattresscar', length: 4.9, width: 1.95, height: 1.93, clearance: 0.15, mass: 1690, front: axle(-1.5, 1.64, 0.34, 0.235, false), rear: axle(1.4, 1.64, 0.34, 0.235, true), cog: [0.6, 0.52] }),
  car({ name: 'camper', length: 5.7, width: 2.25, height: 3.2, clearance: 0.19, mass: 3000, front: axle(-1.8, 1.74, 0.355, 0.225, true), rear: axle(1.6, 1.72, 0.355, 0.225, false), cog: [1.05, 0.55] }),
];

/** The underglow of a tuned car in traffic, one of these by its variant. */
export const GLOWS = ['#12d8ff', '#ff1fc0', '#35ff4a', '#8438ff'] as const;

/** Relative spawn frequency, same order as TRAFFIC_SPECS. In town the taxis and the tuned cars are out, and now and then an ice cream van. */
export const TRAFFIC_WEIGHTS: readonly number[] = [2.25, 1.25, 1, 3.1, 2.55, 1, 0, 0, 0, 0.75, 2.25, 0.3, 0.25, 0.75, 0.6, 0.75, 0.3, 0.3, 0.15];
/** On the highway: no city buses, but lorries and coaches, more tow trucks and the campers. */
export const HIGHWAY_TRAFFIC_WEIGHTS: readonly number[] = [2.15, 1.25, 1, 3.5, 2.3, 0, 0, 3, 1, 1.25, 0.5, 0.15, 1, 0.75, 0.6, 0.25, 0.45, 0.25, 1.1];
