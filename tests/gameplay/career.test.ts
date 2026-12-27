import { describe, expect, it } from 'vitest';
import { ASSISTS, defaultPreferences, type Assists } from '../../src/core/preferences';
import { H7 } from '../../src/game/car/cars';
import { bonusOf, lockOf, reward } from '../../src/game/career/career';
import { createGarage } from '../../src/game/career/garage';
import { measure } from '../../src/game/career/performance';
import { fit, UPGRADES } from '../../src/game/career/upgrades';
import { EVENTS } from '../../src/game/events';
import type { Outcome } from '../../src/game/modes/rules';
import { parseSave } from '../../src/game/save';

const event = (id: string) => EVENTS.find((e) => e.id === id)!;
const finished = (place: number): Outcome => ({
  title: '', won: place === 1, place: { now: place, of: 6 }, headline: { label: 'Race time', value: 200, unit: 'seconds' }, counts: true, figures: [],
});

describe('Career', () => {
  it('pays by place, more for difficulty, and nothing for giving up', () => {
    const save = parseSave({});
    const { credits } = save;
    reward(save, event('lantern-cup'), finished(1), false, 0, 0);
    expect(save.credits - credits).toBe(2500);
    const first = save.reputation;
    expect(first).toBeGreaterThan(0);
    const before = save.credits;
    reward(save, event('lantern-cup'), finished(3), false, 0, 0);
    expect(save.credits - before).toBeLessThan(2500 / 2);
    const now = save.credits;
    expect(reward(save, event('lantern-cup'), { ...finished(1), counts: false }, false, 5, 1)).toEqual([]);
    expect(save.credits).toBe(now);

    const { assists } = defaultPreferences();
    const bare = Object.fromEntries(Object.entries(ASSISTS).map(([k, values]) => [k, values.at(-1)])) as unknown as Assists;
    expect(bonusOf('works', bare)).toBeGreaterThan(bonusOf('works', assists));
    expect(bonusOf('works', assists)).toBeGreaterThan(bonusOf('relaxed', assists));
  });

  it('opens events with reputation, and starts with some open on every kind of road', () => {
    const save = parseSave({});
    expect(lockOf(event('lantern-cup'), save)).toBeNull();
    expect(lockOf(event('ringway-finals'), save)).toContain('reputation');
    save.reputation = 5000;
    expect(EVENTS.every((e) => lockOf(e, save) === null)).toBe(true);
    // Every step can be reached by winning what is open before it.
    let reputation = 0;
    for (let round = 0; round < 60; round++) for (const e of EVENTS) if (e.reputation <= reputation) reputation += Math.round(e.reward / 40);
    expect(Math.max(...EVENTS.map((e) => e.reputation))).toBeLessThan(reputation);
  });
});

describe('Garage', () => {
  it('sells and fits kits that change the car, and remembers them', () => {
    const save = parseSave({ credits: 10_000 });
    const cars: ReturnType<typeof fit>[] = [];
    const garage = createGarage(save, (car) => cars.push(car));
    expect(garage.actions.fitUpgrade('engine', 'race')).toBe(false);
    expect(garage.actions.fitUpgrade('engine', 'sport')).toBe(true);
    expect(save.credits).toBe(1000);
    expect(Math.max(...cars.at(-1)!.spec.engine.torque.map((p) => p[1]))).toBeGreaterThan(Math.max(...H7.engine.torque.map((p) => p[1])));
    // Going back to stock and on again costs nothing more.
    expect(garage.actions.fitUpgrade('engine', 'stock')).toBe(true);
    expect(garage.actions.fitUpgrade('engine', 'sport')).toBe(true);
    expect(save.credits).toBe(1000);
    const again = createGarage(parseSave(JSON.parse(JSON.stringify(save))), () => {});
    expect(again.current()).toEqual(garage.current());
    expect(again.view.upgrades.find((u) => u.id === 'engine')!.options.find((o) => o.fitted)!.id).toBe('sport');
  });

  it('locks settings without the parts, keeps them in range, and resets them', () => {
    const save = parseSave({ credits: 20_000 });
    const garage = createGarage(save, () => {});
    const item = () => garage.view.tuning!.flatMap((g) => g.items).find((i) => i.id === 'springFront')!;
    expect(item().locked).toContain('coilovers');
    garage.actions.tune('springFront', 99);
    expect(garage.current().spec).toEqual(fit(H7, {}).spec);
    garage.actions.fitUpgrade('suspension', 'race');
    garage.actions.tune('springFront', 99);
    expect(item().locked).toBeNull();
    expect(item().value).toBeCloseTo(item().max, 5);
    garage.actions.resetTuning('springs');
    expect(item().value).toBeCloseTo(item().stock, 5);
  });

  it('repairs a damaged or tampered save: nothing is fitted that was not bought', () => {
    const save = parseSave({ credits: 'lots', reputation: -4, parts: [3, 'rims:mesh'], car: { owned: ['engine:street'], fitted: { engine: 'race', brakes: 'stock' }, tuning: { final: 'x' } } });
    expect(save.credits).toBe(4000);
    expect(save.reputation).toBe(0);
    expect(save.parts).toEqual(['rims:mesh']);
    expect(save.cars.h7!.fitted).toEqual({ brakes: 'stock' });
    expect(save.cars.h7!.tuning).toEqual({});
  });
});

describe('Upgrades', () => {
  const stock = fit(H7, {});
  const base = measure(stock, stock);

  it('rates the stock car at 500, and no kit but rain tyres makes the car worse on dry ground', () => {
    expect(base.rating).toBe(500);
    for (const { id, kits } of UPGRADES) {
      for (const kit of kits.slice(1)) {
        const figures = measure(fit(H7, { [id]: kit.id }), stock);
        if (id === 'tyres' && kit.id === 'rain') expect(figures.rating).toBeLessThan(500);
        else expect(figures.rating, `${id}:${kit.id}`).toBeGreaterThanOrEqual(500);
        expect(figures.braking, `${id}:${kit.id}`).toBeLessThan(base.braking * 1.08);
      }
    }
  }, 60_000);

  it('keeps every event with a limit open to the stock car', () => {
    for (const { limit } of EVENTS) if (limit !== undefined) expect(limit).toBeGreaterThan(base.rating);
  });
});
