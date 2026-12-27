import { describe, expect, it, vi } from 'vitest';
import { EVENTS } from '../../src/game/events';
import { carOf, CARS } from '../../src/game/car/cars';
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
    // Opponents only drive cars that can be drawn.
    if (event.id === 'whitepine-rally') expect(sim.rivals.map((r) => r.config.model)).toEqual([carOf('hatch').model, 'h7', carOf('hatch').model]);
    expect(view.garage.cars.map((c) => c.model)).toEqual(CARS.filter((c) => c.modelled).map((c) => c.model));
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

  it('pays for the most help used, not for what is on at the line', () => {
    const run = (help: (seconds: number) => 'on' | 'off') => {
      const { session, drive, preferences } = openSession('boulevard');
      const { actions, view } = session;
      actions.enter!({ modeId: 'score', eventId: 'boulevard-weave', difficultyId: 'steady' } as Parameters<NonNullable<typeof actions.enter>>[0]);
      actions.launch!();
      for (let t = 0; t < 200 && view.session; t++) {
        for (const aid of ['abs', 'traction', 'stability'] as const) preferences.assists[aid] = help(t);
        drive(1);
      }
      return view.results!.rewards!.find((r) => r.label === 'Difficulty and assists')!.value;
    };
    const [helped, late, bare] = [run(() => 'on'), run((t) => (t < 20 ? 'on' : 'off')), run(() => 'off')];
    expect(late).toBe(helped);
    expect(bare).toBeGreaterThan(helped);
  }, 60_000);
});
