/** The simplifier that three ships comes without types. */
declare module 'three/examples/jsm/libs/meshopt_simplifier.module.js' {
  export const MeshoptSimplifier: {
    readonly ready: Promise<void>;
    simplifyWithAttributes(
      indices: Uint32Array,
      positions: Float32Array,
      positionStride: number,
      attributes: Float32Array,
      attributeStride: number,
      weights: readonly number[],
      lock: Uint8Array | null,
      targetIndexCount: number,
      targetError: number,
      flags: readonly 'ErrorAbsolute'[],
    ): [indices: Uint32Array, error: number];
  };
}
