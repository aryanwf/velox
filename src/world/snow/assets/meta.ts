// Written by tools/blender/snow/meta.py. Do not edit.

export const BOULDERS = {
  boulder_a: { height: 2.00, radius: 2.30, size: [4.17, 2.28, 2.80], lods: [{ node: 'boulder_a_0', triangles: 899 }, { node: 'boulder_a_1', triangles: 149 }] },
  boulder_b: { height: 1.16, radius: 1.54, size: [2.77, 1.42, 1.84], lods: [{ node: 'boulder_b_0', triangles: 879 }, { node: 'boulder_b_1', triangles: 155 }] },
  boulder_c: { height: 0.92, radius: 0.90, size: [1.70, 1.17, 1.38], lods: [{ node: 'boulder_c_0', triangles: 836 }, { node: 'boulder_c_1', triangles: 153 }] },
  boulder_d: { height: 0.52, radius: 0.58, size: [1.09, 0.63, 0.67], lods: [{ node: 'boulder_d_0', triangles: 869 }, { node: 'boulder_d_1', triangles: 148 }] },
  boulder_e: { height: 0.34, radius: 0.33, size: [0.62, 0.42, 0.44], lods: [{ node: 'boulder_e_0', triangles: 863 }, { node: 'boulder_e_1', triangles: 156 }] },
} as const;

export const ROADSIDE = {
  fence: { height: 1.31, radius: 2.03, size: [4.03, 1.81, 0.22], lods: [{ node: 'fence', triangles: 256 }] },
  marshal_post: { height: 3.00, radius: 2.44, size: [3.67, 3.30, 2.24], lods: [{ node: 'marshal_post', triangles: 406 }] },
  straw_bale: { height: 0.54, radius: 0.64, size: [1.26, 0.55, 0.72], lods: [{ node: 'straw_bale', triangles: 230 }] },
  course_tape: { height: 1.22, radius: 2.03, size: [4.03, 1.72, 0.06], lods: [{ node: 'course_tape', triangles: 116 }] },
  snowmobile: { height: 1.17, radius: 1.70, size: [1.05, 1.15, 3.12], lods: [{ node: 'snowmobile', triangles: 457 }] },
  arrow_left_1: { height: 1.61, radius: 0.53, size: [1.05, 2.03, 0.12], lods: [{ node: 'arrow_left_1', triangles: 56 }] },
  arrow_left_2: { height: 1.62, radius: 0.88, size: [1.75, 2.05, 0.12], lods: [{ node: 'arrow_left_2', triangles: 76 }] },
  arrow_left_3: { height: 1.70, radius: 1.20, size: [2.39, 2.12, 0.12], lods: [{ node: 'arrow_left_3', triangles: 96 }] },
  arrow_right_1: { height: 1.60, radius: 0.53, size: [1.05, 2.02, 0.12], lods: [{ node: 'arrow_right_1', triangles: 56 }] },
  arrow_right_2: { height: 1.62, radius: 0.88, size: [1.75, 2.05, 0.12], lods: [{ node: 'arrow_right_2', triangles: 76 }] },
  arrow_right_3: { height: 1.70, radius: 1.20, size: [2.39, 2.12, 0.12], lods: [{ node: 'arrow_right_3', triangles: 96 }] },
  gate_start: { height: 8.59, radius: 8.45, size: [16.64, 9.00, 2.77], lods: [{ node: 'gate_start', triangles: 1844 }] },
  gate_finish: { height: 8.59, radius: 8.45, size: [16.64, 9.00, 2.77], lods: [{ node: 'gate_finish', triangles: 1828 }] },
  stand: { height: 3.00, radius: 3.39, size: [6.11, 3.30, 2.71], lods: [{ node: 'stand', triangles: 384 }] },
  fire_basket: { height: 1.42, radius: 0.35, size: [0.70, 1.52, 0.70], lods: [{ node: 'fire_basket', triangles: 414 }] },
  rope_rail: { height: 1.18, radius: 2.07, size: [4.07, 1.58, 0.13], lods: [{ node: 'rope_rail', triangles: 312 }] },
  marker_post: { height: 1.85, radius: 0.18, size: [0.28, 2.35, 0.16], lods: [{ node: 'marker_post', triangles: 209 }] },
  lodge: { height: 4.49, radius: 3.20, size: [4.24, 4.59, 5.12], lods: [{ node: 'lodge', triangles: 540 }] },
  log_stack: { height: 1.75, radius: 2.38, size: [4.22, 2.05, 2.95], lods: [{ node: 'log_stack', triangles: 576 }] },
  lighthouse: { height: 25.00, radius: 12.61, size: [23.88, 25.40, 17.86], lods: [{ node: 'lighthouse', triangles: 2212 }] },
  jetty: { height: 1.75, radius: 7.28, size: [2.29, 2.05, 14.30], lods: [{ node: 'jetty', triangles: 752 }] },
  boat_a: { height: 5.61, radius: 4.11, size: [2.84, 6.06, 7.85], lods: [{ node: 'boat_a', triangles: 224 }] },
  boat_b: { height: 5.59, radius: 4.11, size: [2.84, 6.06, 7.85], lods: [{ node: 'boat_b', triangles: 224 }] },
  birch_a_0: { height: 11.55, radius: 3.71, size: [6.16, 12.07, 5.62], lods: [{ node: 'birch_a_0', triangles: 660 }] },
  birch_a_1: { height: 11.54, radius: 2.84, size: [4.96, 12.06, 4.13], lods: [{ node: 'birch_a_1', triangles: 224 }] },
  birch_b_0: { height: 8.50, radius: 2.56, size: [3.87, 9.02, 3.82], lods: [{ node: 'birch_b_0', triangles: 660 }] },
  birch_b_1: { height: 8.50, radius: 2.00, size: [3.10, 9.02, 3.34], lods: [{ node: 'birch_b_1', triangles: 224 }] },
} as const;

export const SPECTATORS = {
  watching: { height: 1.84, radius: 0.33, size: [0.66, 1.84, 0.35], lods: [{ node: 'watching_0', triangles: 731 }, { node: 'watching_1', triangles: 312 }] },
  filming: { height: 1.83, radius: 0.45, size: [0.64, 1.83, 0.58], lods: [{ node: 'filming_0', triangles: 867 }, { node: 'filming_1', triangles: 364 }] },
  cheering: { height: 1.98, radius: 0.46, size: [0.92, 1.98, 0.39], lods: [{ node: 'cheering_0', triangles: 878 }, { node: 'cheering_1', triangles: 312 }] },
  pockets: { height: 1.94, radius: 0.42, size: [0.82, 1.94, 0.46], lods: [{ node: 'pockets_0', triangles: 571 }, { node: 'pockets_1', triangles: 272 }] },
  waving: { height: 1.75, radius: 0.46, size: [0.74, 1.75, 0.34], lods: [{ node: 'waving_0', triangles: 855 }, { node: 'waving_1', triangles: 352 }] },
  folded: { height: 1.82, radius: 0.38, size: [0.73, 1.82, 0.46], lods: [{ node: 'folded_0', triangles: 835 }, { node: 'folded_1', triangles: 356 }] },
  mug: { height: 1.67, radius: 0.35, size: [0.64, 1.67, 0.60], lods: [{ node: 'mug_0', triangles: 830 }, { node: 'mug_1', triangles: 316 }] },
  peering: { height: 1.76, radius: 0.47, size: [0.76, 1.76, 0.61], lods: [{ node: 'peering_0', triangles: 707 }, { node: 'peering_1', triangles: 324 }] },
} as const;
