/** What a wheel throws up and leaves behind. */
export interface Ground {
  /** 0..1 loose snow: plumes, clumps and pressed tracks. */
  snow: number;
  /** 0..1 water: spray, and lines that dry behind the tyres. */
  water: number;
  /** 0..1 how much sliding rubber smokes and marks. */
  rubber: number;
}

/** Fills `out` for a place on the road and returns it. */
export type GroundSampler = (s: number, x: number, out: Ground) => Ground;
