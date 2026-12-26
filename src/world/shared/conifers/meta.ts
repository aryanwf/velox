// Written by tools/blender/snow/meta.py. Do not edit.
import type { Impostor, ModelInfo } from './types';

export const TREES = {
  spruce_tall: { height: 24.00, radius: 3.40, size: [5.93, 24.5, 6.46], lods: [{ node: 'spruce_tall_0', triangles: 6444 }, { node: 'spruce_tall_1', triangles: 1076 }, { node: 'spruce_tall_2', triangles: 218 }] },
  spruce_mid: { height: 17.00, radius: 2.90, size: [5.24, 17.51, 5.13], lods: [{ node: 'spruce_mid_0', triangles: 5526 }, { node: 'spruce_mid_1', triangles: 1106 }, { node: 'spruce_mid_2', triangles: 206 }] },
  spruce_slim: { height: 20.00, radius: 1.73, size: [3.33, 20.5, 3.1], lods: [{ node: 'spruce_slim_0', triangles: 4328 }, { node: 'spruce_slim_1', triangles: 1150 }, { node: 'spruce_slim_2', triangles: 230 }] },
  fir_wide: { height: 13.00, radius: 3.79, size: [6.87, 13.56, 7.31], lods: [{ node: 'fir_wide_0', triangles: 5684 }, { node: 'fir_wide_1', triangles: 1164 }, { node: 'fir_wide_2', triangles: 158 }] },
  young: { height: 5.00, radius: 1.81, size: [3.01, 5.5, 3.36], lods: [{ node: 'young_0', triangles: 2646 }, { node: 'young_1', triangles: 1136 }, { node: 'young_2', triangles: 146 }] },
  snag: { height: 11.05, radius: 1.94, size: [2.83, 11.55, 3.14], lods: [{ node: 'snag_0', triangles: 4146 }, { node: 'snag_1', triangles: 918 }, { node: 'snag_2', triangles: 138 }] },
} as const satisfies Record<string, ModelInfo>;

export const IMPOSTORS = {
  spruce_tall: { width: 7.802, height: 24.968, base: -0.724, cells: [[0, 0, 0.078125, 0.4], [0.078125, 0, 0.15625, 0.4], [0.15625, 0, 0.234375, 0.4], [0.234375, 0, 0.3125, 0.4], [0.3125, 0, 0.390625, 0.4], [0.390625, 0, 0.46875, 0.4], [0.46875, 0, 0.546875, 0.4], [0.546875, 0, 0.625, 0.4]] },
  spruce_slim: { width: 3.901, height: 20.806, base: -0.603, cells: [[0.625, 0, 0.671875, 0.4], [0.671875, 0, 0.71875, 0.4], [0.71875, 0, 0.765625, 0.4], [0.765625, 0, 0.8125, 0.4], [0.8125, 0, 0.859375, 0.4], [0.859375, 0, 0.90625, 0.4], [0.90625, 0, 0.953125, 0.4], [0.953125, 0, 1, 0.4]] },
  spruce_mid: { width: 6.334, height: 17.736, base: -0.538, cells: [[0, 0.4, 0.078125, 0.75], [0.078125, 0.4, 0.15625, 0.75], [0.15625, 0.4, 0.234375, 0.75], [0.234375, 0.4, 0.3125, 0.75], [0.3125, 0.4, 0.390625, 0.75], [0.390625, 0.4, 0.46875, 0.75], [0.46875, 0.4, 0.546875, 0.75], [0.546875, 0.4, 0.625, 0.75]] },
  snag: { width: 4.326, height: 20.188, base: -0.446, cells: [[0.625, 0.4, 0.671875, 0.75], [0.671875, 0.4, 0.71875, 0.75], [0.71875, 0.4, 0.765625, 0.75], [0.765625, 0.4, 0.8125, 0.75], [0.8125, 0.4, 0.859375, 0.75], [0.859375, 0.4, 0.90625, 0.75], [0.90625, 0.4, 0.953125, 0.75], [0.953125, 0.4, 1, 0.75]] },
  fir_wide: { width: 8.213, height: 13.688, base: -0.474, cells: [[0, 0.75, 0.09375, 1], [0.09375, 0.75, 0.1875, 1], [0.1875, 0.75, 0.28125, 1], [0.28125, 0.75, 0.375, 1], [0.375, 0.75, 0.46875, 1], [0.46875, 0.75, 0.5625, 1], [0.5625, 0.75, 0.65625, 1], [0.65625, 0.75, 0.75, 1]] },
  young: { width: 4.297, height: 8.594, base: -0.436, cells: [[0.75, 0.75, 0.78125, 0.85], [0.78125, 0.75, 0.8125, 0.85], [0.8125, 0.75, 0.84375, 0.85], [0.84375, 0.75, 0.875, 0.85], [0.875, 0.75, 0.90625, 0.85], [0.90625, 0.75, 0.9375, 0.85], [0.9375, 0.75, 0.96875, 0.85], [0.96875, 0.75, 1, 0.85]] },
} as const satisfies Record<keyof typeof TREES, Impostor>;

/** u0, v0, u1, v1 of each frond in the branch atlas; the stem runs along +U. */
export const FRONDS = {
  long_a: [0.0996094, 0.00585938, 0.587891, 0.212891],
  long_b: [0.599609, 0.00585938, 0.994141, 0.212891],
  snowed: [0.0996094, 0.224609, 0.587891, 0.431641],
  broken: [0.599609, 0.224609, 0.994141, 0.431641],
  short_a: [0.0996094, 0.443359, 0.392578, 0.619141],
  short_b: [0.404297, 0.443359, 0.697266, 0.619141],
  sprig: [0.708984, 0.443359, 0.994141, 0.619141],
  curtain: [0.0996094, 0.630859, 0.587891, 0.806641],
  top: [0.599609, 0.630859, 0.994141, 0.806641],
  tier_a: [0.0996094, 0.818359, 0.541016, 0.994141],
  tier_b: [0.552734, 0.818359, 0.994141, 0.994141],
} as const satisfies Record<string, readonly [number, number, number, number]>;
