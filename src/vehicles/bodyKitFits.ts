/**
 * Where the parts of vehicles/bodyKit.ts go on each car, in its own metres. Measured once on the models, and held
 * against them by a test.
 */
import type { VehicleModelId } from '../core/vehicleConfig';

/** Places across the car, from the middle, at which the noses are given. */
export const NOSE_X = [0, 0.15, 0.3, 0.45, 0.55, 0.65, 0.72, 0.78, 0.84] as const;

export interface Nose {
  /** How far ahead of the middle of the car the foot of the front bumper reaches, at each of NOSE_X. */
  readonly ahead: readonly number[];
  /** Height of the underside of the bumper just behind that. */
  readonly under: readonly number[];
  /** Half width of the splitter or lip. */
  readonly half: number;
  /** The stays of the splitter: from x on the blade to the face of the bumper, this far ahead and this high above it. */
  readonly stay: { readonly x: number; readonly ahead: number; readonly rise: number };
}

export const NOSES: Readonly<Record<VehicleModelId, Nose>> = {
  h7: { ahead: [2.371, 2.365, 2.346, 2.312, 2.282, 2.242, 2.211, 2.18, 2.144], under: [0.129, 0.129, 0.129, 0.129, 0.129, 0.129, 0.129, 0.129, 0.129], half: 0.86, stay: { x: 0.42, ahead: 2.238, rise: 0.11 } },
  hatch: { ahead: [2.0, 2.0, 2.015, 1.965, 1.93, 1.885, 1.85, 1.8, 1.7], under: [0.236, 0.236, 0.236, 0.236, 0.232, 0.228, 0.228, 0.228, 0.25], half: 0.79, stay: { x: 0.42, ahead: 1.985, rise: 0.11 } },
  muscle: { ahead: [2.352, 2.35, 2.344, 2.335, 2.325, 2.31, 2.295, 2.268, 2.215], under: [0.206, 0.206, 0.206, 0.206, 0.206, 0.206, 0.206, 0.206, 0.207], half: 0.85, stay: { x: 0.42, ahead: 2.328, rise: 0.1 } },
  rally: { ahead: [2.205, 2.198, 2.18, 2.15, 2.115, 2.062, 2.02, 1.965, 1.865], under: [0.236, 0.235, 0.234, 0.234, 0.226, 0.224, 0.222, 0.23, 0.25], half: 0.81, stay: { x: 0.42, ahead: 2.197, rise: 0.11 } },
  gt: { ahead: [2.258, 2.248, 2.22, 2.175, 2.135, 2.09, 2.045, 1.97, 1.89], under: [0.143, 0.143, 0.143, 0.143, 0.143, 0.143, 0.143, 0.17, 0.19], half: 0.81, stay: { x: 0.42, ahead: 2.192, rise: 0.11 } },
  hyper: { ahead: [2.322, 2.31, 2.275, 2.218, 2.17, 2.109, 2.06, 2.015, 1.973], under: [0.092, 0.092, 0.092, 0.092, 0.092, 0.092, 0.092, 0.091, 0.1], half: 0.82, stay: { x: 0.42, ahead: 2.21, rise: 0.11 } },
};

export interface Sill {
  /** Front and rear end of a skirt, clear of the arches. */
  readonly z: readonly [front: number, rear: number];
  /** At seven places from one end to the other: the widest point of the sill, and how wide it is 7 cm up. */
  readonly out: readonly number[];
  readonly up: readonly number[];
  /** Height of the underside. */
  readonly under: number;
}

export const SILLS: Readonly<Record<VehicleModelId, Sill>> = {
  h7: { z: [-0.97, 0.87], out: [0.963, 0.961, 0.959, 0.959, 0.963, 0.971, 0.977], up: [0.945, 0.946, 0.943, 0.943, 0.948, 0.955, 0.962], under: 0.127 },
  hatch: { z: [-0.8, 0.82], out: [0.879, 0.873, 0.869, 0.868, 0.871, 0.879, 0.892], up: [0.88, 0.874, 0.87, 0.869, 0.872, 0.88, 0.892], under: 0.173 },
  muscle: { z: [-1.02, 0.92], out: [0.912, 0.903, 0.899, 0.897, 0.899, 0.903, 0.911], up: [0.908, 0.896, 0.891, 0.891, 0.893, 0.899, 0.915], under: 0.147 },
  rally: { z: [-0.94, 0.88], out: [0.904, 0.896, 0.892, 0.892, 0.896, 0.902, 0.911], up: [0.905, 0.897, 0.893, 0.893, 0.897, 0.904, 0.912], under: 0.161 },
  gt: { z: [-0.96, 0.85], out: [0.919, 0.903, 0.894, 0.891, 0.894, 0.905, 0.928], up: [0.88, 0.866, 0.86, 0.857, 0.86, 0.871, 0.897], under: 0.136 },
  hyper: { z: [-1.0, 0.86], out: [0.939, 0.904, 0.881, 0.877, 0.89, 0.919, 0.96], up: [0.873, 0.834, 0.817, 0.813, 0.824, 0.854, 0.897], under: 0.096 },
};

/** Places across the car at which the tails are given. */
export const TAIL_X = [0, 0.2, 0.4, 0.6] as const;

export interface Tail {
  /** Where the diffuser starts under the floor: z and the height of the floor there. */
  readonly floor: readonly [z: number, y: number];
  /** z of the lower edge of the rear bumper at each of TAIL_X, and the height of that edge. */
  readonly edge: readonly number[];
  readonly lip: number;
  /** Places of the diffuser's two pairs of fins: on the factory's small ones where it has some. */
  readonly fins: readonly [inner: number, outer: number];
}

/** Only the cars that come without a diffuser of their own to speak of. */
export const TAILS: Readonly<Partial<Record<VehicleModelId, Tail>>> = {
  hatch: { floor: [1.63, 0.24], edge: [1.945, 1.94, 1.925, 1.89], lip: 0.284, fins: [0.16, 0.38] },
  rally: { floor: [1.72, 0.27], edge: [2.176, 2.17, 2.155, 2.126], lip: 0.29, fins: [0.12, 0.31] },
  gt: { floor: [1.7, 0.24], edge: [2.2, 2.196, 2.16, 2.124], lip: 0.222, fins: [0.2, 0.4] },
};
