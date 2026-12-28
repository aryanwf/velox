/** What a wheel can stand on; the names are those of the track surfaces. */
export type GroundKind = 'asphalt' | 'wetAsphalt' | 'puddle' | 'pavement' | 'packedSnow' | 'ice' | 'deepSnow';

export interface Ground {
  /** Friction relative to dry asphalt, on summer tyres. */
  readonly friction: number;
  /** How much later the tyre reaches its best, in slip angle and slip ratio. Loose ground is fastest sideways. */
  readonly peak: number;
  /** Shape of the curve past the peak: 1.42 falls off as on asphalt, towards 1.1 it hardly falls at all. */
  readonly shape: number;
  /** Rolling drag as a share of the load, on top of the tyre's own. */
  readonly drag: number;
}

export const GROUND: Readonly<Record<GroundKind, Ground>> = {
  asphalt: { friction: 1, peak: 1, shape: 1.42, drag: 0 },
  // Much closer to dry than a real wet road: with the true loss the city in the rain was too hard to drive.
  wetAsphalt: { friction: 0.94, peak: 1.05, shape: 1.4, drag: 0 },
  puddle: { friction: 0.85, peak: 1.15, shape: 1.38, drag: 0.02 },
  pavement: { friction: 0.82, peak: 1.05, shape: 1.42, drag: 0.004 },
  packedSnow: { friction: 0.3, peak: 2.3, shape: 1.2, drag: 0.012 },
  ice: { friction: 0.11, peak: 1.5, shape: 1.3, drag: 0 },
  deepSnow: { friction: 0.26, peak: 3, shape: 1.1, drag: 0.17 },
};

export type CompoundId = 'street' | 'rain' | 'slick' | 'winter' | 'studded';

/** Factors on the friction of each ground. */
export const COMPOUNDS: Readonly<Record<CompoundId, Readonly<Record<GroundKind, number>>>> = {
  street: { asphalt: 1, wetAsphalt: 1, puddle: 1, pavement: 1, packedSnow: 1, ice: 1, deepSnow: 1 },
  rain: { asphalt: 0.95, wetAsphalt: 1.06, puddle: 1.12, pavement: 0.95, packedSnow: 1.1, ice: 1, deepSnow: 1.1 },
  slick: { asphalt: 1.14, wetAsphalt: 0.92, puddle: 0.84, pavement: 1.1, packedSnow: 0.6, ice: 0.8, deepSnow: 0.6 },
  winter: { asphalt: 0.84, wetAsphalt: 0.93, puddle: 1.02, pavement: 0.86, packedSnow: 1.35, ice: 1.4, deepSnow: 1.45 },
  studded: { asphalt: 0.76, wetAsphalt: 0.84, puddle: 0.95, pavement: 0.78, packedSnow: 1.55, ice: 2.3, deepSnow: 1.5 },
};

/** The wet road as opponents still have it, so that the milder one is the player's gain alone. */
const RIVAL_FRICTION: Partial<Readonly<Record<GroundKind, number>>> = { wetAsphalt: 0.88, puddle: 0.62 };

/** Ground under one wheel: `share` of `other`, the rest `kind`. */
export interface Patch {
  kind: GroundKind;
  other: GroundKind;
  share: number;
}

const mix = (x: number, y: number, share: number) => x + (y - x) * share;

/** Writes the mixture of a patch for a tyre compound into `out`. */
export function mixGround({ kind, other, share }: Patch, compound: CompoundId, out: { -readonly [K in keyof Ground]: number }, rival = false): void {
  const a = GROUND[kind];
  const b = GROUND[other];
  const factor = COMPOUNDS[compound];
  out.friction = mix(((rival && RIVAL_FRICTION[kind]) || a.friction) * factor[kind], ((rival && RIVAL_FRICTION[other]) || b.friction) * factor[other], share);
  out.peak = mix(a.peak, b.peak, share);
  out.shape = mix(a.shape, b.shape, share);
  out.drag = mix(a.drag, b.drag, share);
}

/**
 * Loose grit beyond the solid lines of the motorway: a little less grip, stones that hold the car back the more the
 * faster it goes, and driven wheels that cannot put their power down at speed.
 */
export const GRIT = {
  grip: 0.12,
  /** Rolling drag as a share of the load: at any speed, per m/s above `from`, and at most. */
  drag: 0.03,
  rise: 0.01,
  from: 34,
  most: 0.28,
  /** m/s from which the power goes, and over how many it is all gone. */
  powerFrom: 36,
  powerOver: 10,
  /** m/s by which all of it starts sooner beside the median, where nothing stands in the way of a cruiser. */
  median: 10,
} as const;

/** Puts `share` 0..1 of the grit under all wheels, alike so that it cannot turn the car. Returns the share of the engine's power that still arrives. */
export function onGrit(grounds: readonly { friction: number; drag: number }[], share: number, speed: number, median = false): number {
  if (share <= 0) return 1;
  const fast = Math.abs(speed) + (median ? GRIT.median : 0);
  const drag = GRIT.drag + Math.min(GRIT.most, GRIT.rise * Math.max(0, fast - GRIT.from));
  for (let i = 0; i < grounds.length; i++) {
    grounds[i]!.friction *= 1 - GRIT.grip * share;
    grounds[i]!.drag += drag * share;
  }
  return 1 - share * Math.min(1, Math.max(0, (fast - GRIT.powerFrom) / GRIT.powerOver));
}
