import type { Track } from '../core/track';

const EVERY = 4;
/** Share of the grip that braking may use while the bend comes closer. */
const BRAKING = 0.6;
/** Bends wider than this need no braking at any speed. */
const STRAIGHT = 5e-4;
const FREE = 1e6;

/**
 * Fastest speed at every point of a track from which all bends ahead can still be taken. Worked out once: the square of
 * that speed is proportional to the grip, so one profile serves every car, driver and surface. `curvature` is that of the
 * path driven, by default the middle of the road.
 */
export function cornerSpeeds(track?: Track, curvature = (s: number): number => track!.curvature(s)): (s: number, grip: number) => number {
  if (!track) return () => Infinity;
  const count = Math.ceil(track.length / EVERY);
  const room = new Float32Array(count).fill(FREE);
  // Backwards, and twice around a circuit, so that the start knows the first bends of the next lap.
  let next = FREE;
  for (let round = track.closed ? 0 : 1; round < 2; round++) {
    for (let i = count - 1; i >= 0; i--) {
      const k = Math.abs(curvature(i * EVERY));
      next = Math.min(FREE, next + 2 * BRAKING * EVERY, k > STRAIGHT ? 1 / k : FREE);
      room[i] = next;
    }
  }
  return (s, grip) => {
    const at = Math.floor(track.wrap(s) / EVERY);
    return Math.sqrt(grip * room[Math.min(count - 1, Math.max(0, at))]!);
  };
}
