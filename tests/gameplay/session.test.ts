import { describe, expect, it, vi } from 'vitest';
import { EVENTS } from '../../src/game/events';
import { openSession } from './openSession';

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
