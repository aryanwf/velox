import { ORIGIN_STEP } from './config';

/**
 * The simulation uses `s`, the distance along the road in float64, and never sees z.
 * Rendering uses z = -(s - originS), so float32 positions stay small on long drives.
 */
export class RoadSpace {
  originS = 0;
  /** Current bend, 1/m; + curves right. */
  bend = 0;
  pivotZ = 0;

  toZ(s: number): number {
    return this.originS - s;
  }

  toS(z: number): number {
    return this.originS - z;
  }

  /**
   * The street is simulated and built straight; shaders curve it sideways ahead of the player.
   * y is untouched, so the planar mirror stays exact. Use this for positions computed on the CPU.
   */
  bendX(z: number): number {
    const d = z - this.pivotZ;
    return this.bend * d * d;
  }

  /** Call once per frame after recentre(). */
  follow(playerS: number): void {
    this.pivotZ = this.toZ(playerS);
    this.bend = 0.00022 * Math.sin(playerS / 430) * Math.sin(playerS / 1170);
  }

  /** Returns the z offset to add to cached positions, or 0 when the origin stays put. */
  recentre(playerS: number): number {
    const next = Math.floor(playerS / ORIGIN_STEP) * ORIGIN_STEP;
    const dz = next - this.originS;
    this.originS = next;
    return dz;
  }
}
