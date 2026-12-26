import type { AttachPoint, Vec3, VehicleSpec } from './types';

const corners = (x: number, y: number, z: number): readonly Vec3[] => [
  [-x, y, -z],
  [x, y, -z],
  [-x, y, z],
  [x, y, z],
];

/** Sizes shared by game (hit boxes) and vehicles (models have to fit). */
export const HERO_SPEC: VehicleSpec = {
  name: 'hero',
  length: 4.6,
  width: 2,
  height: 1.5,
  hoverHeight: 0.3,
  pods: [
    [-0.69, 0.38, -1.75],
    [0.69, 0.38, -1.75],
    [-0.76, 0.38, 1.77],
    [0.76, 0.38, 1.77],
  ],
  thrusters: [
    [-0.31, 0.43, 2.3],
    [0.31, 0.43, 2.3],
  ],
  mass: 1350,
};

/** Rest positions of the hero's named points, in vehicle space. */
export const HERO_ATTACH: Readonly<Record<AttachPoint, Vec3>> = {
  thruster_L: [-0.31, 0.43, 2.3],
  thruster_R: [0.31, 0.43, 2.3],
  pod_FL: [-0.69, 0.38, -1.75],
  pod_FR: [0.69, 0.38, -1.75],
  pod_RL: [-0.76, 0.38, 1.77],
  pod_RR: [0.76, 0.38, 1.77],
  tail_L: [-0.78, 0.82, 2.25],
  tail_R: [0.78, 0.82, 2.25],
  spark_FL: [-0.85, 0.55, -2.2],
  spark_FR: [0.85, 0.55, -2.2],
  spark_RL: [-0.95, 0.6, 2.15],
  spark_RR: [0.95, 0.6, 2.15],
  spark_L: [-0.98, 0.55, 0],
  spark_R: [0.98, 0.55, 0],
};

export const TRAFFIC_SPECS: readonly VehicleSpec[] = [
  { name: 'coupe', length: 4.6, width: 1.9, height: 1.45, hoverHeight: 0.3, pods: corners(0.75, 0.36, 1.6), thrusters: [], mass: 1300 },
  { name: 'van', length: 5.4, width: 2.05, height: 2.6, hoverHeight: 0.35, pods: corners(0.8, 0.4, 1.9), thrusters: [], mass: 2100 },
  { name: 'truck', length: 8.5, width: 2.5, height: 3.6, hoverHeight: 0.4, pods: corners(1, 0.45, 3.2), thrusters: [], mass: 7500 },
  { name: 'sedan', length: 4.9, width: 1.95, height: 1.65, hoverHeight: 0.3, pods: corners(0.76, 0.36, 1.7), thrusters: [], mass: 1600 },
  { name: 'suv', length: 4.8, width: 2, height: 1.95, hoverHeight: 0.35, pods: corners(0.78, 0.4, 1.6), thrusters: [], mass: 1950 },
  { name: 'bus', length: 11, width: 2.55, height: 3.5, hoverHeight: 0.4, pods: corners(1, 0.45, 4), thrusters: [], mass: 11000 },
];

/** Relative spawn frequency, same order as TRAFFIC_SPECS. */
export const TRAFFIC_WEIGHTS: readonly number[] = [4, 2, 1, 5, 3, 1];
