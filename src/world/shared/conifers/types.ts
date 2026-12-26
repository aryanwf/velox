export interface ModelInfo {
  /** Above the ground, metres. */
  readonly height: number;
  /** Farthest point from the vertical axis, metres. */
  readonly radius: number;
  /** Bounding box, x y z, including what is below the ground. */
  readonly size: readonly [number, number, number];
  /** Node names in the GLB, nearest level first. */
  readonly lods: readonly { readonly node: string; readonly triangles: number }[];
}

export interface Impostor {
  /** Size of the whole cell in metres. The trunk stands in the middle of the width. */
  readonly width: number;
  readonly height: number;
  /** Height of the lower edge of the cell above the ground, metres; below zero. */
  readonly base: number;
  /**
   * u0, v0 (upper left), u1, v1 (lower right) for the 8 views. In view k the camera stands at
   * (sin a, 0, cos a) from the tree, a = k * 45 degrees, in the axes of the model.
   */
  readonly cells: readonly (readonly [number, number, number, number])[];
}
