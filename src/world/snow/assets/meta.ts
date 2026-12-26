// Written by tools/blender/snow/meta.py. Do not edit.
import type { ModelInfo } from '../../shared/conifers/types';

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
