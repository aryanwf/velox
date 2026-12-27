import { SIM_DT } from '../../src/core/config';
import { EventBus } from '../../src/core/events';
import { defaultPreferences } from '../../src/core/preferences';
import { roadCondition } from '../../src/core/roadCondition';
import type { Weather } from '../../src/core/settings';
import { loadTrack } from '../../src/core/tracks';
import type { GameContext } from '../../src/core/types';
import { neutral } from '../../src/game/controls';
import { createSession } from '../../src/game/session';
import { Simulation } from '../../src/game/simulation';
import { TrackSurface } from '../../src/game/surface';

/** The game as the menus see it, without a browser. */
export function openSession(trackId: string, weather: Weather = 'rain') {
  const track = loadTrack(trackId);
  const bus = new EventBus();
  const road = new TrackSurface(track, () => 0);
  const settings = { weather };
  const prepareRoad = () => (road.condition = roadCondition(track.map, settings.weather));
  prepareRoad();
  const sim = new Simulation(1, bus, road);
  const preferences = defaultPreferences();
  const ctx = { track, bus, params: { seed: 1 }, preferences } as unknown as GameContext;
  const session = createSession(ctx, sim, prepareRoad);
  const drive = (seconds: number) => {
    for (let i = 0; i < seconds / SIM_DT; i++) {
      sim.step(SIM_DT, neutral(), true);
      session.step(SIM_DT);
    }
  };
  return { sim, session, bus, drive, preferences, settings };
}
