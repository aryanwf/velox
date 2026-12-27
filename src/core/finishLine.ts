import type { Track } from './track';

/** Road left behind the finish, metres. From 210 km/h a car needs 290 to stop on snow. */
const RUN_OUT = 150;
const RUN_OUT_SNOW = 380;

/** Finish line of a race or stage over a whole point-to-point route, in metres from the start. Races measure there and the map puts up its arch there. */
export const finishLine = (track: Pick<Track, 'map' | 'length'>): number => track.length - (track.map === 'snow' ? RUN_OUT_SNOW : RUN_OUT);
