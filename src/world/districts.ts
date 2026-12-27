import { CHUNK_LENGTH } from '../core/config';
import type { Track } from '../core/track';

/**
 * Which part of the city a chunk belongs to. The road itself never changes, so a district is made of
 * what stands around it. Tunnels hide the hard changes; industry fades into downtown plot by plot.
 */
export type DistrictKind = 'downtown' | 'tunnel' | 'elevated' | 'industrial';

export interface District {
  readonly kind: DistrictKind;
  /** Chunks since the district began, and until it ends (0 for the last chunk). */
  readonly since: number;
  readonly left: number;
}

/** Inner outline of the tunnel, right half, from the walkway to the crown. */
export const TUNNEL = { section: 8, wall: 7.7, spring: 4.7, crown: 6.7, crownHalf: 6.65, lampX: 3.3, lampY: 6.5 } as const;

/** About 85 s at 200 km/h. The first stretch is the downtown canyon and takes 30 s. */
const CYCLE: readonly (readonly [DistrictKind, number])[] = [
  ['downtown', 26],
  ['tunnel', 5],
  ['elevated', 18],
  ['tunnel', 5],
  ['industrial', 20],
];
export const CYCLE_CHUNKS = CYCLE.reduce((sum, [, length]) => sum + length, 0);

export function districtAt(index: number, track?: Track): District {
  if (track && track.id !== 'boulevard') return laidOut(index, track);
  // Behind the start line the canyon simply goes on.
  if (index < 0) return { kind: 'downtown', since: 0, left: CYCLE[0]![1] };
  let at = index % CYCLE_CHUNKS;
  for (const [kind, length] of CYCLE) {
    if (at < length) return { kind, since: at, left: length - 1 - at };
    at -= length;
  }
  throw new Error('unreachable');
}

/** First and last chunk of the nearest stretch of one kind that touches the range, or null. */
/** Districts as the track defines them. */
function laidOut(index: number, track: Track): District {
  const at = (i: number) => track.district((i + 0.5) * CHUNK_LENGTH);
  const kind = at(index);
  let since = 0;
  let left = 0;
  while (since < 40 && at(index - since - 1) === kind) since++;
  while (left < 40 && at(index + left + 1) === kind) left++;
  return { kind, since, left };
}

export function findStretch(kind: DistrictKind, from: number, to: number, track?: Track): readonly [number, number] | null {
  for (let i = from; i <= to; i++) {
    const d = districtAt(i, track);
    if (d.kind === kind) return [i - d.since, i + d.left];
  }
  return null;
}
