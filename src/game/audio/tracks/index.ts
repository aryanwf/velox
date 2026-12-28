import type { MusicTrackId } from '../../../core/music';
import { compile, type Score, type Track } from '../score';
import { fourthLane } from './fourthLane';
import { hoarfrost } from './hoarfrost';
import { searchlight } from './searchlight';
import { sodiumRain } from './sodiumRain';
import { warmBay } from './warmBay';

/** All notes are worked out once, as the game loads, so that a change of track costs nothing. */
export const TRACKS = Object.fromEntries(
  [warmBay, sodiumRain, fourthLane, hoarfrost, searchlight].map((score: Score) => [score.id, compile(score)]),
) as Readonly<Record<MusicTrackId, Track>>;
