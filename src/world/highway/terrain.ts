/** Metres from the paved edge at which the ground beside the road has a corner. */
export const VERGE_OFFSETS = [0, 0.4, 1, 1.8, 3, 4.6, 6.5, 9, 13, 19, 28, 42, 62, 90, 130, 188] as const;

const smooth = (from: number, to: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/** Smooth noise along the lap, -1..1, that meets itself at the end. */
function wave(lap: number, s: number, metres: number, seed: number): number {
  const cells = Math.max(3, Math.round(lap / metres));
  const at = (s / lap) * cells;
  const i = Math.floor(at);
  const value = (n: number) => {
    const h = Math.sin((((n % cells) + cells) % cells) * 127.1 + seed * 311.7) * 43758.5453;
    return (h - Math.floor(h)) * 2 - 1;
  };
  const t = at - i;
  return value(i) + (value(i + 1) - value(i)) * t * t * (3 - 2 * t);
}

/** Height of the ground beside the road, in metres above it. */
export type GroundAt = (s: number, side: -1 | 1, off: number) => { readonly y: number; readonly ice: number };

/** Height of the ground as drawn: straight lines between the corners at VERGE_OFFSETS. */
export function groundHeight(at: GroundAt, s: number, side: -1 | 1, off: number): number {
  let i = 0;
  while (i < VERGE_OFFSETS.length - 2 && VERGE_OFFSETS[i + 1]! < off) i++;
  const [a, b] = [VERGE_OFFSETS[i]!, VERGE_OFFSETS[i + 1]!];
  const from = at(s, side, a).y;
  return from + ((at(s, side, b).y - from) * (off - a)) / (b - a);
}

/** Height of the snow above the road edge. `level` 0..1 flattens it for ramps and services. Ridge left by the plough, ditch, then a cutting, a bank or level fields. */
export function vergeHeight(lap: number, s: number, side: -1 | 1, off: number, level = 0): number {
  const seed = side * 13 + 40;
  const ridge = (0.5 + 0.22 * wave(lap, s, 17, seed)) * smooth(0.1, 1.5, off) * (1 - smooth(1.9, 4, off));
  const ditch = -0.75 * smooth(2.2, 4.6, off) * (1 - smooth(5, 9, off));
  const cut = wave(lap, s, 520, seed + 1);
  const slope = (cut > 0 ? 9 : 5) * cut * smooth(5, 34, off);
  const hills = (7 * wave(lap, s, 310, seed + 2) + 9 * (wave(lap, s, 900, seed + 3) + 0.5)) * smooth(26, 170, off);
  const lumps = (0.35 * wave(lap, s, 34, seed + 4 + Math.round(off)) + 0.1) * smooth(4, 16, off);
  // Level ground lies a little lower, out of the way of the ramps.
  return (ridge + ditch + slope + hills + lumps) * (1 - level * (1 - smooth(110, 188, off))) - level * 0.45 * smooth(0.3, 5, off) - 0.02;
}
