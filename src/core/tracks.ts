import { Track, type TrackDefinition, type TrackSegment } from './track';

/** A bend given by its angle in degrees, + turns right. */
export function bend(degrees: number, radius: number, more: Omit<TrackSegment, 'length' | 'radius'> = {}): TrackSegment {
  return { length: (Math.abs(degrees) * Math.PI * radius) / 180, radius: Math.sign(degrees) * radius, ...more };
}

export const straight = (length: number, more: Omit<TrackSegment, 'length' | 'radius'> = {}): TrackSegment => ({ length, ...more });

/** The long street of the free drive: bends too wide to need braking. Two rounds of City's districts long. */
const boulevard: TrackDefinition = {
  id: 'boulevard',
  map: 'city',
  name: 'Boulevard',
  closed: true,
  segments: [
    straight(500),
    bend(30, 900, { ease: 200 }),
    bend(-30, 900, { ease: 200 }),
    straight(400, { ease: 200 }),
    bend(90, 800, { ease: 200 }),
    straight(500, { ease: 200 }),
    bend(90, 800, { ease: 200 }),
    straight(500, { ease: 200 }),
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
  map: 'city',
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

const LEFT = -0.06;
const RIGHT = 0.06;

/** Through the forest, down to the lake, across the ice and up the other side. About 4 km. */
const whitepine: TrackDefinition = {
  id: 'whitepine',
  name: 'Whitepine',
  map: 'snow',
  closed: false,
  halfWidth: 4.5,
  surface: 'packedSnow',
  shoulder: 'deepSnow',
  runoff: 7,
  segments: [
    straight(180),
    bend(35, 140, { ease: 40, bank: RIGHT, climb: 2 }),
    straight(90, { ease: 40, climb: 4 }),
    straight(60, { ease: 30, climb: -2 }),
    bend(-70, 90, { ease: 30, bank: LEFT }),
    straight(120, { climb: 3 }),
    bend(50, 60, { ease: 24, bank: RIGHT }),
    bend(-55, 70, { ease: 24, bank: LEFT, climb: 2 }),
    straight(140, { climb: 6, ease: 40 }),
    straight(50, { climb: -3, ease: 24 }),
    bend(100, 45, { ease: 20, bank: RIGHT, climb: -3 }),
    straight(200, { climb: -9, ease: 40 }),
    bend(-60, 110, { ease: 30, bank: LEFT, climb: -4 }),
    bend(30, 160, { ease: 30, bank: RIGHT, climb: -2 }),
    straight(150, { climb: 0, ease: 40 }),
    straight(420, { ease: 20, surface: 'ice', halfWidth: 9 }),
    straight(110, { ease: 20 }),
    bend(-85, 55, { ease: 24, bank: LEFT, climb: 4 }),
    straight(130, { climb: 7, ease: 30 }),
    bend(65, 75, { ease: 30, bank: RIGHT, climb: 4 }),
    straight(45, { climb: 3, ease: 20 }),
    straight(45, { climb: -3, ease: 20 }),
    straight(80),
    bend(-120, 38, { ease: 18, bank: LEFT, climb: 3 }),
    straight(170, { climb: 5, ease: 30 }),
    bend(80, 100, { ease: 30, bank: RIGHT }),
    straight(100, { climb: -3, ease: 30 }),
    bend(45, 130, { ease: 30, bank: RIGHT, climb: -3 }),
    straight(520, { ease: 40, climb: -4 }),
    straight(200),
  ],
};

/** A bend of the motorway. It leans in more the tighter it is. */
const sweep = (degrees: number, radius: number, more: Omit<TrackSegment, 'length' | 'radius'> = {}): TrackSegment =>
  bend(degrees, radius, { ease: 220, bank: (Math.sign(degrees) * 46) / radius, lanes: 4, ...more });
const run = (length: number, more: Omit<TrackSegment, 'length' | 'radius'> = {}): TrackSegment => straight(length, { ease: 220, lanes: 4, ...more });
/** The fifth lane. They come in pairs: the first leads to an exit, the second starts at an entry. */
const ramp = (length: number, more: Omit<TrackSegment, 'length' | 'radius'> = {}): TrackSegment => straight(length, { ease: 140, lanes: 5, ...more });

/** Winter motorway around the invented city of Varnmoor, for top speed: no bend is tighter than 900 m. About 21 km. */
const varnmoor: TrackDefinition = {
  id: 'varnmoor',
  name: 'Varnmoor Ring',
  map: 'highway',
  closed: true,
  lanes: 5,
  laneWidth: 3.6,
  shoulderWidth: 3,
  innerShoulder: 1.2,
  oncoming: { lanes: 4, median: 5 },
  runoff: 0.4,
  // The straights are already solved, so that the loop closes at once when it loads.
  segments: [
    run(901),
    sweep(80, 950, { climb: 9 }),
    run(466, { climb: 5 }),
    sweep(-35, 1100, { climb: -9 }),
    ramp(235, { ease: 220 }),
    run(296, { ease: 140 }),
    ramp(235, { climb: 6 }),
    sweep(55, 900, { climb: 8 }),
    run(644, { climb: -13 }),
    sweep(-40, 1300, { climb: -7 }),
    ramp(270, { ease: 220 }),
    run(434, { ease: 140 }),
    ramp(270, { climb: 5 }),
    sweep(50, 1400, { climb: 9 }),
    run(601, { climb: -7 }),
    sweep(65, 1050, { climb: -10 }),
    run(386, { climb: 6 }),
    sweep(75, 1000, { climb: 9 }),
    run(362, { climb: 4 }),
    sweep(-45, 1000, { climb: -8 }),
    run(350, { climb: -5 }),
    sweep(55, 1400, { climb: 7 }),
    ramp(265, { ease: 220 }),
    run(418, { ease: 140 }),
    ramp(265, { climb: -6 }),
    sweep(-30, 1600, { climb: 5 }),
    run(445, { climb: 4 }),
    sweep(60, 1200, { climb: -7 }),
    // The services lie in the middle of this one.
    run(250, { climb: -5 }),
    ramp(280),
    run(480, { ease: 140 }),
    ramp(290, { climb: -5 }),
    sweep(70, 1250, { climb: 5 }),
  ],
};

export const TRACKS: Readonly<Record<string, TrackDefinition>> = { boulevard, proving, whitepine, varnmoor };
export const DEFAULT_TRACK = 'boulevard';

const built = new Map<string, Track>();

/** The track with this id, or the default one. Built once: tracks do not change. */
export function loadTrack(id: string): Track {
  const def = TRACKS[id] ?? TRACKS[DEFAULT_TRACK]!;
  let track = built.get(def.id);
  if (!track) built.set(def.id, (track = new Track(def)));
  return track;
}
