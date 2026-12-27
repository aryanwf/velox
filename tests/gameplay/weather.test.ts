import { afterEach, describe, expect, it, vi } from 'vitest';
import { SIM_DT } from '../../src/core/config';
import { EventBus } from '../../src/core/events';
import { roadCondition } from '../../src/core/roadCondition';
import { WEATHERS, type Weather } from '../../src/core/settings';
import { loadTrack } from '../../src/core/tracks';
import { neutral } from '../../src/game/controls';
import { race } from '../../src/game/modes/race';
import { Simulation } from '../../src/game/simulation';
import { TrackSurface } from '../../src/game/surface';
import { openSession } from './openSession';

function onRoad(trackId: string, weather: Weather, puddles: (x: number, s: number) => number = () => 0) {
  const track = loadTrack(trackId);
  const road = new TrackSurface(track, puddles);
  road.condition = roadCondition(track.map, weather);
  return { track, road, sim: new Simulation(1, new EventBus(), road) };
}

/** Metres from 100 km/h to a stop. */
function braking(trackId: string, weather: Weather): number {
  const { sim } = onRoad(trackId, weather, () => 0.6);
  sim.reset(1, { s: 60, speed: 27.8, traffic: 0 });
  sim.mode = 'playing';
  const from = sim.player.s;
  while (sim.player.speed > 0.5 && sim.time < 15) sim.step(SIM_DT, { ...neutral(), brake: 1 }, false);
  return sim.player.s - from;
}

afterEach(() => void vi.unstubAllGlobals());

describe('Weather on the road', () => {
  it('stops shortest in the dry and longest in a storm, and only in the city', () => {
    const [clear, drizzle, rain, storm] = WEATHERS.map((w) => braking('boulevard', w)) as [number, number, number, number];
    expect(drizzle).toBeGreaterThan(clear * 1.05);
    expect(rain).toBeGreaterThan(drizzle);
    expect(storm).toBeGreaterThan(rain);
    for (const other of ['varnmoor', 'whitepine']) expect(braking(other, 'storm')).toBe(braking(other, 'clear'));
  });

  it('gives opponents higher speeds and later braking points in the dry', () => {
    const lap = (weather: Weather) => {
      const { track, sim } = onRoad('copperyard', weather);
      const rules = race({ laps: 1, opponents: 1, traffic: 0 });
      rules.start(sim, { track, seed: 1, level: 0.5 });
      rules.launch!();
      sim.mode = 'playing';
      while (sim.rivals[0]!.s < track.length && sim.time < 120) {
        sim.step(SIM_DT, neutral(), true);
        rules.step(sim, SIM_DT);
      }
      return sim.time;
    };
    expect(lap('clear')).toBeLessThan(lap('rain') - 1.5);
  }, 60_000);

  it('keeps best results in the dry apart, counts older ones as wet, and reads the weather when a run starts', () => {
    let kept = JSON.stringify({ version: 5, bests: { 'copperyard-dash': 260, 'whitepine-stage': 190 } });
    vi.stubGlobal('localStorage', { getItem: () => kept, setItem: (_: string, value: string) => void (kept = value) });
    const best = (weather: Weather, id = 'copperyard-dash', on = 'copperyard') => openSession(on, weather).session.view.events!.find((e) => e.id === id)!.best?.value ?? null;
    expect(best('rain')).toBe(260);
    expect(best('storm')).toBe(260);
    expect(best('clear')).toBeNull();
    // Snow is snow, whatever the weather in the city.
    expect(best('clear', 'whitepine-stage')).toBe(190);
    expect(best('clear', 'whitepine-stage', 'whitepine')).toBe(190);

    const { session, drive, settings } = openSession('boulevard', 'rain');
    settings.weather = 'clear';
    session.actions.enter!({ modeId: 'score', eventId: 'boulevard-weave', difficultyId: 'steady' } as Parameters<NonNullable<typeof session.actions.enter>>[0]);
    drive(20);
    session.actions.finish();
    const { bests } = JSON.parse(kept) as { bests: Record<string, number> };
    expect(bests['boulevard-weave@dry']).toBeGreaterThan(0);
    expect(bests['boulevard-weave']).toBeUndefined();
  }, 60_000);
});
