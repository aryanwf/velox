import type { Vec3, VehicleSpec } from './types';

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
  pods: corners(0.78, 0.38, 1.75),
  thrusters: [
    [-0.31, 0.48, 2.3],
    [0.31, 0.48, 2.3],
  ],
};

export const TRAFFIC_SPECS: readonly VehicleSpec[] = [
  { name: 'coupe', length: 4.6, width: 1.9, height: 1.45, hoverHeight: 0.3, pods: corners(0.75, 0.36, 1.6), thrusters: [] },
  { name: 'van', length: 5.4, width: 2.05, height: 2.6, hoverHeight: 0.35, pods: corners(0.8, 0.4, 1.9), thrusters: [] },
  { name: 'truck', length: 8.5, width: 2.5, height: 3.6, hoverHeight: 0.4, pods: corners(1, 0.45, 3.2), thrusters: [] },
];

/** Relative spawn frequency, same order as TRAFFIC_SPECS. */
export const TRAFFIC_WEIGHTS: readonly number[] = [5, 3, 1];
