import { CHUNK_LENGTH, ROAD } from '../core/config';
import type { Rng } from '../core/rng';
import type { Corner, Track } from '../core/track';
import type { ChunkPlan } from './layout';
import { brakingDistance, racingCorners } from './rubber';

/** What turns a street into a race track: kerbs to drive over, barriers, markers, the start and its stands. */

const MODULE = 4;
/** Metres past the kerb to the face of a barrier, as Track.runoff has it. */
const BARRIER = 0.45;
/** Bends tighter than this get tyre walls; wider ones get concrete. */
const TIGHT = 90;
const GRID = 8;

type Side = -1 | 1;

/** What the rest of the layout has to leave free. `z` is chunk-local and negative, as everywhere in a plan. */
export interface RaceZones {
  /** A barrier stands at the kerb here. */
  guarded(side: number, z: number): boolean;
  /** The bend itself with its approach: nothing parked, no loose objects. */
  bend(z: number): boolean;
  /** Grandstands take the front row of this side. */
  stands(side: number): boolean;
}

export const NO_RACE: RaceZones = { guarded: () => false, bend: () => false, stands: () => false };

/** Signed distance along the route from a to b, the short way round on a circuit. */
function ahead(track: Track, a: number, b: number): number {
  const d = b - a;
  if (!track.closed) return d;
  return d - Math.round(d / track.length) * track.length;
}

const within = (track: Track, s: number, from: number, to: number) => {
  const d = ahead(track, (from + to) / 2, s);
  return Math.abs(d) <= (to - from) / 2;
};

const outer = (c: Corner): Side => (c.angle > 0 ? -1 : 1);

/** Corners that can matter to a chunk: braking boards stand up to 150 m before one. */
function nearCorners(track: Track, place: number): readonly Corner[] {
  const middle = (place + 0.5) * CHUNK_LENGTH;
  return racingCorners(track).filter((c) => within(track, middle, c.from - 200, c.to + 100));
}

export function raceZones(track: Track | undefined, place: number): RaceZones {
  if (!track) return NO_RACE;
  if (racingCorners(track).length === 0) return NO_RACE;
  const corners = nearCorners(track, place);
  const at = (z: number) => place * CHUNK_LENGTH - z;
  const middle = (place + 0.5) * CHUNK_LENGTH;
  const straight = !corners.some((c) => within(track, middle, c.from - 48, c.to + 56));
  return {
    guarded: (side, z) => corners.some((c) => side === outer(c) && within(track, at(z), c.from - 10, c.to + 26)),
    bend: (z) => corners.some((c) => within(track, at(z), c.from - 18, c.to + 30)),
    stands: (side) => side === 1 && straight && within(track, middle, -70, 130) && track.district(middle) !== 'tunnel' && track.district(middle) !== 'elevated',
  };
}

const yawOf = (side: number) => (side < 0 ? Math.PI : 0);

export function planRace(
  plan: ChunkPlan,
  track: Track | undefined,
  place: number,
  rng: Rng,
  zones: RaceZones,
  person: (rng: Rng, x: number, z: number, yaw: number) => void,
): void {
  if (!track) return;
  if (racingCorners(track).length === 0) return;
  const corners = nearCorners(track, place);
  const start = place * CHUNK_LENGTH;
  const kerb = ROAD.halfWidth;
  const y = ROAD.kerbHeight;
  const covered = (s: number) => track.district(s) === 'tunnel';

  for (let i = 0; i < CHUNK_LENGTH / MODULE; i++) {
    const z = -(i + 0.5) * MODULE;
    const s = start - z;
    for (const c of corners) {
      const out = outer(c);
      const length = c.to - c.from;
      const apron = Math.max(14, length * 0.45);
      if (within(track, s, c.apex - apron, c.apex + apron)) plan.part('rumble', -out * (kerb - 0.42), 0, z, 1, 1, 1, yawOf(-out));
      if (within(track, s, (c.apex + c.to) / 2, c.to + 26)) plan.part('rumble', out * (kerb - 0.42), 0, z, 1, 1, 1, yawOf(out));
      if (covered(s) || !within(track, s, c.from - 8, c.to + 24)) continue;
      const wall = out * (kerb + BARRIER);
      if (c.radius < TIGHT) plan.part('tyreWall', wall + out * 0.36, y, z, 1, 1, 1, yawOf(out));
      else plan.part('jersey', wall + out * 0.3, y, z, 1, 1, 1, yawOf(out));
      plan.part('catchFence', wall + out * 0.95, y, z, 1, 1, 1, yawOf(out));
      // Further apart in wide bends, where they would overlap from the driver's seat.
      if (i % (c.radius < TIGHT ? 2 : 4) === 0 && within(track, s, c.from + length * 0.2, c.to)) {
        plan.part(out < 0 ? 'chevronR' : 'chevronL', wall + out * 1.75, y + 0.75, z, 1, 1, 1, -out * 0.62);
      }
    }
  }

  for (const c of corners) {
    const out = outer(c);
    const distance = brakingDistance(track, c);
    for (const bars of [3, 2, 1] as const) {
      const s = c.from - (distance * bars) / 3;
      const z = -ahead(track, start, s);
      if (z > 0 || z <= -CHUNK_LENGTH || covered(s)) continue;
      // Not where the barrier or the exit of another bend is.
      if (corners.some((o) => o !== c && within(track, s, o.from - 10, o.to + 30))) continue;
      plan.part(`brake${bars}`, out * (kerb + 0.95), y, z);
    }
    // People behind the fence, where the cars slide towards them.
    if (c.radius < TIGHT) {
      for (let k = 0; k < 26; k++) {
        const s = c.apex - 8 + rng.next() * (c.to + 18 - c.apex + 8);
        const x = out * (kerb + rng.range(2.4, 3.3));
        const own = rng.fork('fan', k);
        const z = -ahead(track, start, s);
        if (z <= 0 && z > -CHUNK_LENGTH && !covered(s)) person(own, x, z, (out * Math.PI) / 2);
      }
    }
  }

  if (place === 0) {
    plan.part('startGantry', 0, 0, -0.6);
    plan.part('startLine', 0, 0, -0.01);
  }
  if (track.closed) {
    for (let slot = 0; slot < GRID; slot++) {
      const { s, x } = track.gridSlot(slot);
      const z = -ahead(track, start, s + 2.6);
      if (z <= 0 && z > -CHUNK_LENGTH) plan.part('gridBox', x, 0, z);
    }
  }
  if (zones.stands(1)) {
    for (let i = 0; i < CHUNK_LENGTH / 8; i++) {
      const z = -(i + 0.5) * 8;
      plan.part('grandstand', ROAD.buildingLine + 0.1, y, z);
      plan.part('crowd', ROAD.buildingLine + 0.1, y, z, 1, 1, rng.chance(0.5) ? 1 : 0.97);
    }
    for (let i = 0; i < CHUNK_LENGTH / MODULE; i++) {
      const z = -(i + 0.5) * MODULE;
      plan.part('jersey', kerb + BARRIER + 0.3, y, z);
      plan.part('catchFence', kerb + BARRIER + 0.95, y, z);
    }
  }
}
