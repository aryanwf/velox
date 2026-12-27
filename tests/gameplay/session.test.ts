import { describe, expect, it, vi } from 'vitest';
import { SIM_DT } from '../../src/core/config';
import { EventBus } from '../../src/core/events';
import { defaultPreferences } from '../../src/core/preferences';
import { loadTrack } from '../../src/core/tracks';
import type { GameContext } from '../../src/core/types';
import { neutral } from '../../src/game/controls';
import { EVENTS } from '../../src/game/events';
import { createSession } from '../../src/game/session';
import { Simulation } from '../../src/game/simulation';
import { TrackSurface } from '../../src/game/surface';

/** The game as the menus see it, without a browser. */
export function openSession(trackId: string) {
  const track = loadTrack(trackId);
  const bus = new EventBus();
  const sim = new Simulation(1, bus, new TrackSurface(track, () => 0));
  const ctx = { track, bus, params: { seed: 1 }, preferences: defaultPreferences() } as unknown as GameContext;
  const session = createSession(ctx, sim);
  const drive = (seconds: number) => {
    for (let i = 0; i < seconds / SIM_DT; i++) {
      sim.step(SIM_DT, neutral(), true);
      session.step(SIM_DT);
    }
  };
  return { sim, session, drive };
}

describe('Session', () => {
  it.each(EVENTS.map((e) => [e.id, e] as const))('leads %s from the menu to the results and back', (_, event) => {
    // A driver with a name, for whom every event is open.
    vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ reputation: 5000 }), setItem: () => {} });
    const { sim, session, drive } = openSession(event.trackId);
    const { view, actions } = session;
    expect(view.events!.find((e) => e.id === event.id)!.locked).toBeNull();
    actions.enter!({ modeId: event.modeId, eventId: event.id, difficultyId: 'steady' } as Parameters<NonNullable<typeof actions.enter>>[0]);
    expect(view.session?.modeId).toBe(event.modeId);
    if (event.id === 'whitepine-rally') expect(sim.rivals.map((r) => r.config.model)).toEqual(['hatch', 'h7', 'hatch']);
    if (view.session!.grid) actions.launch!();
    expect(view.session!.grid).toBeNull();
    drive(5);
    expect(sim.player.speed).toBeGreaterThan(3);
    actions.finish();
    expect(view.session).toBeNull();
    expect(view.results?.modeId).toBe(event.modeId);
    actions.restart();
    expect(view.session?.modeId).toBe(event.modeId);
    expect(view.results).toBeNull();
    actions.quit();
    expect(view.session).toBeNull();
  }, 60_000);
});
