import { ROAD } from '../core/config';
import type { Track } from '../core/track';

/** Centres of the lanes to drive in at a point of the route, left to right. */
export type Lanes = (s: number) => readonly number[];

const EVERY = 8;

/** Lanes of a track, or of the plain city street without one. A narrow road without markings has two tracks to drive in. */
export function lanesOf(track?: Track): Lanes {
  if (!track) return () => ROAD.lanes;
  const known = new Map<number, readonly number[]>();
  return (s) => {
    const at = Math.floor(track.wrap(s) / EVERY);
    let lanes = known.get(at);
    if (!lanes) {
      const half = track.halfWidth(s);
      lanes = track.lanes(s);
      if (lanes.some((x) => x - 1 < track.edge(s, -1) || x + 1 > track.edge(s, 1))) lanes = [-0.42 * half, 0.42 * half];
      known.set(at, lanes);
    }
    return lanes;
  };
}

export const nearestLane = (lanes: readonly number[], x: number): number =>
  lanes.reduce((near, lane, i) => (Math.abs(lane - x) < Math.abs(lanes[near]! - x) ? i : near), 0);

export const laneWidth = (lanes: readonly number[]): number => (lanes.length > 1 ? lanes[1]! - lanes[0]! : ROAD.laneWidth);
