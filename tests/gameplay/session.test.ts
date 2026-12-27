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
    if (event.id === 'whitepine-rally') expect(sim.rivals.map((r) => r.config.model)).toEqual(Array(3).fill(carOf('hatch').model));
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

  it('preselects the easiest level for a new player, and the next one after a win', () => {
    let kept = '{}';
    vi.stubGlobal('localStorage', { getItem: () => kept, setItem: (_: string, value: string) => void (kept = value) });
    const standard = (view: { difficulties?: readonly { id: string; standard?: boolean }[] }) => view.difficulties!.filter((d) => d.standard).map((d) => d.id);
    const { sim, session, drive } = openSession('boulevard');
    const race = (difficultyId: string, win: boolean) => {
      session.actions.enter!({ modeId: 'race', eventId: 'boulevard-sprint', difficultyId } as Parameters<NonNullable<typeof session.actions.enter>>[0]);
      session.actions.launch!();
      drive(4);
      // Straight to the line, alone or behind everybody else.
      if (!win) sim.field.forEach(({ racer }) => racer.place(4990, 0, 40));
      drive(win ? 0 : 2);
      sim.me.place(4999, 3, 40);
      drive(1);
      expect(session.view.results?.place?.now === 1).toBe(win);
    };
    expect(standard(session.view)).toEqual(['relaxed']);
    race('relaxed', false);
    expect(standard(session.view)).toEqual(['relaxed']);
    race('relaxed', true);
    expect(session.view.results!.nextDifficulty).toBe('steady');
    expect(standard(openSession('boulevard').session.view)).toEqual(['steady']);
    // Winning again below that changes nothing.
    race('relaxed', true);
    expect(session.view.results!.nextDifficulty).toBeNull();
    kept = JSON.stringify({ version: 5, bests: { 'lantern-cup': 230 } });
    expect(standard(openSession('boulevard').session.view)).toEqual(['steady']);
  });

  it('pays no new best for a run that the player ended', () => {
    let kept = JSON.stringify({ version: 5 });
    vi.stubGlobal('localStorage', { getItem: () => kept, setItem: (_: string, value: string) => void (kept = value) });
    const { session, drive } = openSession('boulevard');
    session.actions.enter!({ modeId: 'score', eventId: 'boulevard-weave', difficultyId: null } as Parameters<NonNullable<typeof session.actions.enter>>[0]);
    drive(30);
    session.actions.finish();
    expect(session.view.results!.headline.value).toBeGreaterThan(0);
    expect(session.view.results!.rewards).toEqual([]);
  });

  it('counts rewinds, allows fewer on harder levels, pays a little less and keeps no best result', () => {
    let kept = '{}';
    vi.stubGlobal('localStorage', { getItem: () => kept, setItem: (_: string, value: string) => void (kept = value) });
    const race = (difficultyId: string, tries: number) => {
      kept = JSON.stringify({ version: 5, reputation: 5000 });
      const { sim, session, drive } = openSession('boulevard');
      const { actions, view } = session;
      actions.enter!({ modeId: 'race', eventId: 'boulevard-sprint', difficultyId } as Parameters<NonNullable<typeof actions.enter>>[0]);
      actions.launch!();
      drive(5);
      let used = 0;
      for (let i = 0; i < tries; i++) {
        if (session.rewinding(true)) used++;
        for (let n = 0; n < 40; n++) session.rewinding(true);
        for (let n = 0; n < 60 && session.rewinding(false); n++);
        drive(1);
      }
      const left = view.session!.rewind?.left;
      sim.me.place(4999, 3, 40);
      drive(1);
      const { rewards, figures, headline } = view.results!;
      return { used, left, record: headline.record, bonus: rewards.find((r) => r.label === 'Difficulty and assists')!.value, prize: rewards[0]!.value, said: figures.some((f) => f.label.startsWith('Rewinds')), bests: Object.keys((JSON.parse(kept) as { bests: object }).bests) };
    };
    const clean = race('steady', 0);
    expect(clean).toMatchObject({ used: 0, record: true, said: false, bests: ['boulevard-sprint'] });
    const helped = race('steady', 5);
    expect(helped).toMatchObject({ used: 3, record: false, said: true, bests: [] });
    expect(helped.bonus / helped.prize).toBeLessThan(clean.bonus / clean.prize - 0.03);
    expect(race('relaxed', 5)).toMatchObject({ used: 5, left: null });
    expect(race('works', 2).used).toBe(0);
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
