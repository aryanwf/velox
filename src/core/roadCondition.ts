import type { Weather } from './settings';
import type { MapId } from './track';

/** How the weather leaves the road. The simulation drives on it, and the picture should show the same. */
export interface RoadCondition {
  /** 0 dry .. 1 soaked. Tyres feel a wet road from 0.5 on. */
  readonly wetness: number;
  /** Standing water, as a factor on the puddles of WetnessField. */
  readonly standing: number;
}

const DRY: RoadCondition = { wetness: 0, standing: 0 };

/** The time of day changes nothing here: dawn, day and dusk in the menu are clear, unless they say rain. */
const CITY: Readonly<Record<Weather, RoadCondition>> = {
  clear: DRY,
  drizzle: { wetness: 0.85, standing: 0.5 },
  rain: { wetness: 1, standing: 1 },
  storm: { wetness: 1, standing: 1.6 },
};

/** The highway is dry in all its conditions, and on the snow map the ground itself says what is ice and what is snow. */
export const roadCondition = (map: MapId, weather: Weather): RoadCondition => (map === 'city' ? CITY[weather] : DRY);

export const isWet = ({ wetness }: RoadCondition): boolean => wetness > 0.5;
