// Written by tools/blender/snow/meta.py. Do not edit.
import type { Impostor, ModelInfo } from './index';

export const TREES = {
  spruce_tall: { height: 24.00, radius: 3.26, size: [5.77, 24.5, 5.98], lods: [{ node: 'spruce_tall_0', triangles: 5002 }, { node: 'spruce_tall_1', triangles: 1250 }, { node: 'spruce_tall_2', triangles: 218 }] },
  spruce_mid: { height: 17.00, radius: 2.88, size: [5.4, 17.5, 5.37], lods: [{ node: 'spruce_mid_0', triangles: 4232 }, { node: 'spruce_mid_1', triangles: 1102 }, { node: 'spruce_mid_2', triangles: 206 }] },
  spruce_slim: { height: 20.00, radius: 1.69, size: [2.89, 20.5, 2.93], lods: [{ node: 'spruce_slim_0', triangles: 2790 }, { node: 'spruce_slim_1', triangles: 1134 }, { node: 'spruce_slim_2', triangles: 230 }] },
  fir_wide: { height: 13.00, radius: 3.51, size: [6.62, 13.53, 6.69], lods: [{ node: 'fir_wide_0', triangles: 4240 }, { node: 'fir_wide_1', triangles: 1062 }, { node: 'fir_wide_2', triangles: 158 }] },
  young: { height: 5.00, radius: 1.68, size: [2.85, 5.5, 3.23], lods: [{ node: 'young_0', triangles: 1678 }, { node: 'young_1', triangles: 1084 }, { node: 'young_2', triangles: 146 }] },
  snag: { height: 11.05, radius: 1.94, size: [2.83, 11.55, 3.14], lods: [{ node: 'snag_0', triangles: 4146 }, { node: 'snag_1', triangles: 918 }, { node: 'snag_2', triangles: 138 }] },
} as const satisfies Record<string, ModelInfo>;

export const BOULDERS = {
  boulder_a: { height: 2.00, radius: 2.30, size: [4.17, 2.28, 2.8], lods: [{ node: 'boulder_a_0', triangles: 899 }, { node: 'boulder_a_1', triangles: 149 }] },
  boulder_b: { height: 1.16, radius: 1.54, size: [2.77, 1.42, 1.84], lods: [{ node: 'boulder_b_0', triangles: 879 }, { node: 'boulder_b_1', triangles: 155 }] },
  boulder_c: { height: 1.36, radius: 0.81, size: [1.48, 1.67, 1.19], lods: [{ node: 'boulder_c_0', triangles: 815 }, { node: 'boulder_c_1', triangles: 136 }] },
  boulder_d: { height: 0.52, radius: 0.58, size: [1.09, 0.63, 0.67], lods: [{ node: 'boulder_d_0', triangles: 869 }, { node: 'boulder_d_1', triangles: 148 }] },
  boulder_e: { height: 0.34, radius: 0.33, size: [0.62, 0.42, 0.44], lods: [{ node: 'boulder_e_0', triangles: 863 }, { node: 'boulder_e_1', triangles: 156 }] },
} as const satisfies Record<string, ModelInfo>;

export const ROADSIDE = {
  marker_pole: { height: 2.15, radius: 0.05, size: [0.1, 2.65, 0.1], lods: [{ node: 'marker_pole', triangles: 182 }] },
  fence: { height: 1.31, radius: 2.03, size: [4.03, 1.81, 0.22], lods: [{ node: 'fence', triangles: 256 }] },
  mesh_barrier: { height: 1.20, radius: 2.00, size: [4.0, 1.7, 0.1], lods: [{ node: 'mesh_barrier', triangles: 414 }] },
  marshal_post: { height: 3.00, radius: 2.44, size: [3.67, 3.3, 2.24], lods: [{ node: 'marshal_post', triangles: 334 }] },
  arrow_left_1: { height: 1.61, radius: 0.53, size: [1.05, 2.03, 0.12], lods: [{ node: 'arrow_left_1', triangles: 56 }] },
  arrow_left_2: { height: 1.61, radius: 0.79, size: [1.56, 2.03, 0.12], lods: [{ node: 'arrow_left_2', triangles: 64 }] },
  arrow_left_3: { height: 1.60, radius: 1.03, size: [2.06, 2.03, 0.12], lods: [{ node: 'arrow_left_3', triangles: 72 }] },
  arrow_right_1: { height: 1.60, radius: 0.53, size: [1.05, 2.02, 0.12], lods: [{ node: 'arrow_right_1', triangles: 56 }] },
  arrow_right_2: { height: 1.61, radius: 0.78, size: [1.56, 2.03, 0.12], lods: [{ node: 'arrow_right_2', triangles: 64 }] },
  arrow_right_3: { height: 1.59, radius: 1.04, size: [2.06, 2.02, 0.12], lods: [{ node: 'arrow_right_3', triangles: 72 }] },
  arch_start: { height: 6.89, radius: 8.91, size: [17.26, 7.02, 4.42], lods: [{ node: 'arch_start', triangles: 804 }] },
  arch_finish: { height: 6.89, radius: 8.91, size: [17.26, 7.02, 4.42], lods: [{ node: 'arch_finish', triangles: 788 }] },
  tyre_stack: { height: 0.93, radius: 0.36, size: [0.68, 0.93, 0.69], lods: [{ node: 'tyre_stack', triangles: 502 }] },
  straw_bale: { height: 0.54, radius: 0.64, size: [1.26, 0.55, 0.72], lods: [{ node: 'straw_bale', triangles: 230 }] },
  course_tape: { height: 1.22, radius: 2.03, size: [4.03, 1.72, 0.06], lods: [{ node: 'course_tape', triangles: 116 }] },
  timing_hut: { height: 4.20, radius: 1.99, size: [3.0, 4.3, 2.62], lods: [{ node: 'timing_hut', triangles: 457 }] },
  snowmobile: { height: 1.17, radius: 1.70, size: [1.05, 1.15, 3.12], lods: [{ node: 'snowmobile', triangles: 457 }] },
} as const satisfies Record<string, ModelInfo>;

export const SPECTATORS = {
  watching: { height: 1.84, radius: 0.34, size: [0.67, 1.84, 0.35], lods: [{ node: 'watching_0', triangles: 731 }, { node: 'watching_1', triangles: 312 }] },
  filming: { height: 1.83, radius: 0.45, size: [0.64, 1.83, 0.58], lods: [{ node: 'filming_0', triangles: 867 }, { node: 'filming_1', triangles: 364 }] },
  cheering: { height: 1.98, radius: 0.47, size: [0.92, 1.98, 0.39], lods: [{ node: 'cheering_0', triangles: 878 }, { node: 'cheering_1', triangles: 312 }] },
  pockets: { height: 1.94, radius: 0.45, size: [0.88, 1.94, 0.46], lods: [{ node: 'pockets_0', triangles: 571 }, { node: 'pockets_1', triangles: 272 }] },
  waving: { height: 1.75, radius: 0.46, size: [0.74, 1.75, 0.34], lods: [{ node: 'waving_0', triangles: 855 }, { node: 'waving_1', triangles: 352 }] },
  folded: { height: 1.82, radius: 0.38, size: [0.72, 1.82, 0.46], lods: [{ node: 'folded_0', triangles: 835 }, { node: 'folded_1', triangles: 356 }] },
  mug: { height: 1.67, radius: 0.36, size: [0.66, 1.67, 0.6], lods: [{ node: 'mug_0', triangles: 830 }, { node: 'mug_1', triangles: 316 }] },
  peering: { height: 1.76, radius: 0.47, size: [0.79, 1.76, 0.61], lods: [{ node: 'peering_0', triangles: 707 }, { node: 'peering_1', triangles: 324 }] },
} as const satisfies Record<string, ModelInfo>;

export const IMPOSTORS = {
  spruce_tall: { width: 7.802, height: 24.968, base: -0.724, cells: [[0, 0, 0.078125, 0.4], [0.078125, 0, 0.15625, 0.4], [0.15625, 0, 0.234375, 0.4], [0.234375, 0, 0.3125, 0.4], [0.3125, 0, 0.390625, 0.4], [0.390625, 0, 0.46875, 0.4], [0.46875, 0, 0.546875, 0.4], [0.546875, 0, 0.625, 0.4]] },
  spruce_slim: { width: 3.901, height: 20.806, base: -0.603, cells: [[0.625, 0, 0.671875, 0.4], [0.671875, 0, 0.71875, 0.4], [0.71875, 0, 0.765625, 0.4], [0.765625, 0, 0.8125, 0.4], [0.8125, 0, 0.859375, 0.4], [0.859375, 0, 0.90625, 0.4], [0.90625, 0, 0.953125, 0.4], [0.953125, 0, 1, 0.4]] },
  spruce_mid: { width: 6.334, height: 17.736, base: -0.538, cells: [[0, 0.4, 0.078125, 0.75], [0.078125, 0.4, 0.15625, 0.75], [0.15625, 0.4, 0.234375, 0.75], [0.234375, 0.4, 0.3125, 0.75], [0.3125, 0.4, 0.390625, 0.75], [0.390625, 0.4, 0.46875, 0.75], [0.46875, 0.4, 0.546875, 0.75], [0.546875, 0.4, 0.625, 0.75]] },
  snag: { width: 4.326, height: 20.188, base: -0.446, cells: [[0.625, 0.4, 0.671875, 0.75], [0.671875, 0.4, 0.71875, 0.75], [0.71875, 0.4, 0.765625, 0.75], [0.765625, 0.4, 0.8125, 0.75], [0.8125, 0.4, 0.859375, 0.75], [0.859375, 0.4, 0.90625, 0.75], [0.90625, 0.4, 0.953125, 0.75], [0.953125, 0.4, 1, 0.75]] },
  fir_wide: { width: 8.213, height: 13.688, base: -0.474, cells: [[0, 0.75, 0.09375, 1], [0.09375, 0.75, 0.1875, 1], [0.1875, 0.75, 0.28125, 1], [0.28125, 0.75, 0.375, 1], [0.375, 0.75, 0.46875, 1], [0.46875, 0.75, 0.5625, 1], [0.5625, 0.75, 0.65625, 1], [0.65625, 0.75, 0.75, 1]] },
  young: { width: 3.972, height: 7.945, base: -0.410, cells: [[0.75, 0.75, 0.78125, 0.85], [0.78125, 0.75, 0.8125, 0.85], [0.8125, 0.75, 0.84375, 0.85], [0.84375, 0.75, 0.875, 0.85], [0.875, 0.75, 0.90625, 0.85], [0.90625, 0.75, 0.9375, 0.85], [0.9375, 0.75, 0.96875, 0.85], [0.96875, 0.75, 1, 0.85]] },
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
