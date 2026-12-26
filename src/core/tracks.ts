import { Track, type TrackDefinition, type TrackSegment } from './track';

/** A bend given by its angle in degrees, + turns right. */
export function bend(degrees: number, radius: number, more: Omit<TrackSegment, 'length' | 'radius'> = {}): TrackSegment {
  return { length: (Math.abs(degrees) * Math.PI * radius) / 180, radius: Math.sign(degrees) * radius, ...more };
}

export const straight = (length: number, more: Omit<TrackSegment, 'length' | 'radius'> = {}): TrackSegment => ({ length, ...more });

/** The long street of the free drive: bends too wide to need braking. */
const boulevard: TrackDefinition = {
  id: 'boulevard',
  name: 'Boulevard',
  closed: true,
  segments: [
    straight(600),
    bend(30, 900, { ease: 200 }),
    bend(-30, 900, { ease: 200 }),
    straight(400, { ease: 200 }),
    bend(90, 800, { ease: 200 }),
    straight(500, { ease: 200 }),
    bend(90, 800, { ease: 200 }),
    straight(700, { ease: 200 }),
    bend(-20, 1100, { ease: 200 }),
    bend(20, 1100, { ease: 200 }),
    straight(500, { ease: 200 }),
    bend(90, 800, { ease: 200 }),
    straight(500, { ease: 200 }),
    bend(90, 800, { ease: 200 }),
  ],
};

/** For development: each kind of bend, from wide to as tight as a street corner. */
const proving: TrackDefinition = {
  id: 'proving',
  name: 'Proving ground',
  closed: true,
  segments: [
    straight(260),
    bend(90, 18, { ease: 12 }),
    straight(220, { ease: 12 }),
    bend(90, 60, { ease: 24 }),
    straight(160, { ease: 24 }),
    bend(-45, 40),
    straight(60),
    bend(45, 40),
    straight(180),
    bend(90, 30),
    straight(300),
    bend(90, 120, { ease: 40 }),
  ],
};

export const TRACKS: Readonly<Record<string, TrackDefinition>> = { boulevard, proving };
export const DEFAULT_TRACK = 'boulevard';

const built = new Map<string, Track>();

/** The track with this id, or the default one. Built once: tracks do not change. */
export function loadTrack(id: string): Track {
  const def = TRACKS[id] ?? TRACKS[DEFAULT_TRACK]!;
  let track = built.get(def.id);
  if (!track) built.set(def.id, (track = new Track(def)));
  return track;
}
