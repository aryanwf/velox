/**
 * The numbers that fit the spoilers of spoilers.ts to each car. The decks were measured from the models once, and
 * tests/vehicles/spoilers.test.ts holds them against the files.
 */
import { spoilerDesign, type VehicleConfig, type VehicleModelId } from '../core/vehicleConfig';

/**
 * The top of the body behind: at each `x` across the car (both sides are alike), where the deck ends and its height at
 * DEPTHS (spoilers.ts) ahead of that end. On the hatch the deck is the roof, and it ends at the rear window.
 */
export interface Deck {
  readonly x: readonly number[];
  readonly end: readonly number[];
  readonly y: readonly (readonly number[])[];
}

/** A lip or a ducktail: what lies on the deck, metres. */
export interface Resting {
  readonly half: number;
  /** From its front edge to the end of the deck. */
  readonly chord: number;
  /** Of the trailing edge above the deck, and how thick that edge is. */
  readonly height: number;
  readonly edge: number;
  /** How far the trailing edge stands out behind the end of the deck, and the foot of the back face in front of it. */
  readonly over: number;
  readonly tuck: number;
  /** How far ahead of the end of the deck the part is set. */
  readonly back: number;
  /** Over how much of each side it runs out to nothing. */
  readonly tip: number;
  /** 1 is a straight wedge, more is hollow. */
  readonly curve: number;
}

/** A wing on two stands, metres. */
export interface Winged {
  readonly half: number;
  readonly chord: number;
  readonly thick: number;
  /** Angle of attack, radians. */
  readonly rake: number;
  /** Height of the middle of the blade over the deck under it. */
  readonly clear: number;
  /** How far the trailing edge is ahead of the end of the deck; negative behind it. */
  readonly ahead: number;
  /** Where the stands are across the car. */
  readonly stand: number;
  readonly standChord: number;
  readonly standThick: number;
  /** Where a stand meets the blade and the deck, z from the middle of the blade. */
  readonly standTop: number;
  readonly standFoot: number;
  /** How far the tips bend down, without end plates. */
  readonly droop: number;
  readonly plate: { readonly tall: number; readonly long: number; readonly thick: number; readonly drop: number } | null;
  /** The top of a spine in the middle of the deck, where a third strut stands. */
  readonly spine?: { readonly z: number; readonly top: number };
}

export const DECKS: Readonly<Record<VehicleModelId, Deck>> = {
  h7: {
    x: [0, 0.15, 0.3, 0.45, 0.6, 0.7, 0.8],
    end: [2.205, 2.2, 2.19, 2.18, 2.135, 2.115, 2.11],
    y: [
      [0.811, 0.82, 0.824, 0.83, 0.835, 0.841, 0.847, 0.852],
      [0.811, 0.819, 0.824, 0.829, 0.834, 0.84, 0.846, 0.852],
      [0.811, 0.819, 0.824, 0.828, 0.834, 0.84, 0.859, 0.865],
      [0.811, 0.819, 0.823, 0.828, 0.835, 0.841, 0.847, 0.853],
      [0.833, 0.838, 0.844, 0.851, 0.859, 0.867, 0.875, 0.883],
      [0.836, 0.842, 0.85, 0.859, 0.868, 0.876, 0.886, 0.896],
      [0.827, 0.825, 0.838, 0.851, 0.864, 0.876, 0.888, 0.9],
    ],
  },
  hatch: {
    x: [0, 0.15, 0.3, 0.42, 0.5, 0.56],
    end: [1.495, 1.49, 1.485, 1.48, 1.47, 1.465],
    y: [
      [1.374, 1.383, 1.388, 1.394, 1.399, 1.403, 1.407, 1.411],
      [1.374, 1.382, 1.387, 1.393, 1.398, 1.402, 1.406, 1.41],
      [1.369, 1.378, 1.383, 1.389, 1.393, 1.397, 1.401, 1.405],
      [1.363, 1.371, 1.377, 1.383, 1.387, 1.39, 1.395, 1.398],
      [1.358, 1.366, 1.372, 1.377, 1.381, 1.385, 1.388, 1.387],
      [1.317, 1.324, 1.333, 1.368, 1.37, 1.373, 1.377, 1.38],
    ],
  },
  muscle: {
    x: [0, 0.15, 0.3, 0.45, 0.6, 0.7, 0.8],
    end: [2.335, 2.33, 2.325, 2.32, 2.31, 2.29, 2.28],
    y: [
      [0.942, 0.953, 0.954, 0.956, 0.959, 0.961, 0.963, 0.964],
      [0.951, 0.952, 0.953, 0.956, 0.958, 0.96, 0.961, 0.963],
      [0.947, 0.95, 0.951, 0.954, 0.956, 0.958, 0.959, 0.96],
      [0.935, 0.946, 0.947, 0.949, 0.952, 0.954, 0.955, 0.956],
      [0.93, 0.941, 0.943, 0.945, 0.947, 0.947, 0.949, 0.95],
      [0.941, 0.943, 0.945, 0.947, 0.949, 0.95, 0.951, 0.952],
      [0.93, 0.934, 0.937, 0.942, 0.946, 0.951, 0.955, 0.959],
    ],
  },
  rally: {
    x: [0, 0.15, 0.3, 0.45, 0.6, 0.68, 0.76],
    end: [2.165, 2.16, 2.155, 2.14, 2.115, 2.095, 2.085],
    y: [
      [0.995, 1.005, 1.006, 1.007, 1.008, 1.007, 1.005, 1.003],
      [0.997, 1.004, 1.006, 1.006, 1.007, 1.007, 1.004, 1.002],
      [0.992, 1.002, 1.003, 1.004, 1.005, 1.004, 1.002, 1],
      [0.992, 0.999, 1, 1.001, 1.002, 1.001, 0.998, 0.996],
      [0.988, 0.996, 0.996, 0.998, 0.998, 0.996, 0.994, 0.991],
      [0.988, 0.989, 0.989, 0.991, 0.992, 0.991, 0.989, 0.986],
      [0.962, 0.966, 0.971, 0.975, 0.977, 0.978, 0.977, 0.976],
    ],
  },
  gt: {
    x: [0, 0.15, 0.3, 0.45, 0.6, 0.68, 0.76],
    end: [2.185, 2.18, 2.17, 2.15, 2.12, 2.1, 2.08],
    y: [
      [0.891, 0.9, 0.903, 0.907, 0.911, 0.914, 0.917, 0.92],
      [0.892, 0.9, 0.903, 0.907, 0.91, 0.913, 0.916, 0.919],
      [0.887, 0.897, 0.9, 0.903, 0.907, 0.91, 0.913, 0.918],
      [0.884, 0.892, 0.893, 0.897, 0.901, 0.904, 0.907, 0.92],
      [0.874, 0.882, 0.886, 0.89, 0.894, 0.898, 0.897, 0.914],
      [0.87, 0.873, 0.878, 0.884, 0.889, 0.894, 0.898, 0.908],
      [0.849, 0.856, 0.863, 0.872, 0.879, 0.887, 0.894, 0.9],
    ],
  },
  // In the middle the engine cover's spine stands above the deck: the columns beside it are the deck.
  hyper: {
    x: [0, 0.15, 0.3, 0.45, 0.6, 0.7, 0.8],
    end: [2.205, 2.2, 2.185, 2.165, 2.13, 2.1, 2.035],
    y: [
      [0.824, 0.836, 0.837, 0.84, 0.842, 0.842, 0.852, 0.87],
      [0.825, 0.834, 0.836, 0.838, 0.84, 0.84, 0.851, 0.87],
      [0.824, 0.83, 0.834, 0.835, 0.838, 0.838, 0.84, 0.854],
      [0.82, 0.828, 0.83, 0.834, 0.836, 0.838, 0.839, 0.839],
      [0.822, 0.828, 0.833, 0.839, 0.843, 0.847, 0.85, 0.853],
      [0.821, 0.826, 0.833, 0.84, 0.846, 0.852, 0.858, 0.861],
      [0.813, 0.82, 0.829, 0.837, 0.846, 0.854, 0.861, 0.866],
    ],
  },
};

/** Without a lip and a ducktail where a car has none. */
interface Fit {
  readonly lip?: Resting;
  readonly ducktail?: Resting;
  readonly wing: Winged;
  readonly gt: Winged;
}

const lip = (half: number, more: Partial<Resting> = {}): Resting => ({ half, chord: 0.11, height: 0.036, edge: 0.014, over: 0.012, tuck: 0.012, back: 0, tip: 0.16, curve: 1.7, ...more });
const ducktail = (half: number, more: Partial<Resting> = {}): Resting => ({ half, chord: 0.3, height: 0.12, edge: 0.02, over: 0.035, tuck: 0.028, back: 0, tip: 0.17, curve: 2.4, ...more });
const street = (half: number, stand: number, more: Partial<Winged> = {}): Winged => ({
  half, chord: 0.19, thick: 0.11, rake: 0.1, clear: 0.15, ahead: 0, stand, standChord: 0.1, standThick: 0.028, standTop: 0.01, standFoot: -0.07, droop: 0.028, plate: null, ...more,
});
const racing = (half: number, stand: number, more: Partial<Winged> = {}): Winged => ({
  half, chord: 0.27, thick: 0.12, rake: 0.15, clear: 0.25, ahead: -0.04, stand, standChord: 0.13, standThick: 0.022, standTop: 0.02, standFoot: -0.1, droop: 0,
  plate: { tall: 0.19, long: 0.33, thick: 0.011, drop: 0.012 }, ...more,
});

/** Where the hypercar's engine cover ends in a blade that its factory wing sits on. */
const SPINE = { z: 2.045, top: 0.954 } as const;

export const FITS: Readonly<Record<VehicleModelId, Fit>> = {
  h7: { lip: lip(0.76), ducktail: ducktail(0.77), wing: street(0.7, 0.45), gt: racing(0.77, 0.45, { clear: 0.23 }) },
  // The roof's edge, over the rear window: the parts stand out over the glass, and the wings are low on the roof.
  hatch: {
    lip: lip(0.54, { over: 0.075, tuck: 0.004, height: 0.03, tip: 0.1 }),
    ducktail: ducktail(0.55, { chord: 0.22, over: 0.13, tuck: 0.004, height: 0.09, tip: 0.1 }),
    wing: street(0.55, 0.32, { clear: 0.11, ahead: -0.07, chord: 0.17, standFoot: -0.11, droop: 0.02 }),
    gt: racing(0.62, 0.34, { clear: 0.14, ahead: -0.12, chord: 0.23, standFoot: -0.16, plate: { tall: 0.16, long: 0.28, thick: 0.011, drop: 0.015 } }),
  },
  muscle: { lip: lip(0.78), ducktail: ducktail(0.79, { height: 0.125 }), wing: street(0.72, 0.45), gt: racing(0.79, 0.47) },
  rally: { lip: lip(0.74), ducktail: ducktail(0.75, { chord: 0.27 }), wing: street(0.69, 0.43), gt: racing(0.76, 0.45, { clear: 0.27 }) },
  gt: { lip: lip(0.71), ducktail: ducktail(0.72), wing: street(0.66, 0.42), gt: racing(0.73, 0.43) },
  hyper: {
    wing: street(0.72, 0.45, { clear: 0.18, spine: SPINE }),
    gt: racing(0.8, 0.47, { clear: 0.215, plate: { tall: 0.165, long: 0.33, thick: 0.011, drop: 0.012 }, spine: SPINE }),
  },
};

/**
 * Where the models have the shade of their own spoiler baked into the deck: half width, from which z and y on, and how
 * light the deck around it is. It is lifted to that when the spoiler gives way to another. See heroMaterial.ts.
 */
export type Shade = readonly [half: number, z: number, y: number, light: number];
const SHADE: Readonly<Record<VehicleModelId, Shade>> = {
  h7: [0.92, 1.75, 0.72, 1],
  hatch: [0.6, 1.2, 1.2, 1],
  muscle: [0.97, 1.9, 0.75, 1],
  rally: [0.85, 1.75, 0.85, 1],
  gt: [0.9, 1.8, 0.72, 1],
  // The whole deck lies under the factory wing here, softly shaded.
  hyper: [0.9, 1.9, 0.72, 0.45],
};
const NONE: Shade = [0, 0, 0, 0];

export function shadeOf(config: VehicleConfig): Shade {
  return spoilerDesign(config) ? SHADE[config.model] : NONE;
}
