import { afterEach, describe, expect, it, vi } from 'vitest';
import { ASSISTS, defaultPreferences, type Assists } from '../../src/core/preferences';
import { SIM_DT } from '../../src/core/config';
import { EventBus } from '../../src/core/events';
import { LAP_CAR, racingLine } from '../../src/core/racingLine';
import { loadTrack } from '../../src/core/tracks';
import { CARS, H7, HATCH } from '../../src/game/car/cars';
import { bonusOf, gainOf, lockOf, reward } from '../../src/game/career/career';
import { createGarage, statsOf } from '../../src/game/career/garage';
import { laps, measure } from '../../src/game/career/performance';
import { REFERENCE_LAPS } from '../../src/game/career/referenceLaps';
import { fit, UPGRADES } from '../../src/game/career/upgrades';
import { EVENTS } from '../../src/game/events';
import type { Outcome } from '../../src/game/modes/rules';
import { neutral } from '../../src/game/controls';
import { parseSave, SAVE_VERSION } from '../../src/game/save';
import { Simulation } from '../../src/game/simulation';
import { TrackSurface } from '../../src/game/surface';

const event = (id: string) => EVENTS.find((e) => e.id === id)!;
const finished = (place: number): Outcome => ({
  title: '', won: place === 1, place: { now: place, of: 6 }, headline: { label: 'Race time', value: 200, unit: 'seconds' }, counts: true, figures: [],
});

describe('Career', () => {
  it('pays by place, more for difficulty, and nothing for giving up', () => {
    const save = parseSave({});
    const { credits } = save;
    reward(save, event('lantern-cup'), finished(1), 0, 0, 0);
    expect(save.credits - credits).toBe(event('lantern-cup').reward);
    const first = save.reputation;
    expect(first).toBeGreaterThan(0);
    const before = save.credits;
    reward(save, event('lantern-cup'), finished(3), 0, 0, 0);
    expect(save.credits - before).toBeLessThan(event('lantern-cup').reward * 0.7);
    const now = save.credits;
    expect(reward(save, event('lantern-cup'), { ...finished(1), counts: false }, 0, 5, 1)).toEqual([]);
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
    // A new player can try every mode once.
    for (const mode of new Set(EVENTS.map((e) => e.modeId))) expect(EVENTS.some((e) => e.modeId === mode && e.reputation === 0), mode).toBe(true);
    save.reputation = 5000;
    expect(EVENTS.every((e) => lockOf(e, save) === null)).toBe(true);
    // Every step can be reached by winning what is open before it.
    let reputation = 0;
    for (let round = 0; round < 60; round++) for (const e of EVENTS) if (e.reputation <= reputation) reputation += 20;
    expect(Math.max(...EVENTS.map((e) => e.reputation))).toBeLessThan(reputation);
  });
});

describe('Balance', () => {
  /** What somebody who neither wins nor loses gets: fourth place, or a result a sixth below the target. Standard difficulty and aids. */
  const ordinary = (save: ReturnType<typeof parseSave>, e: (typeof EVENTS)[number], place = 4) => {
    const { assists } = defaultPreferences();
    const value = e.parLower ? e.par! / 0.84 : (e.par ?? 1) * 0.84;
    const outcome: Outcome = e.opponents > 0 ? finished(Math.min(place, e.opponents + 1)) : { ...finished(1), place: null, headline: { label: '', value, unit: 'points' } };
    reward(save, e, outcome, 0, 0, bonusOf(e.opponents > 0 ? 'steady' : null, assists));
  };
  /** Credits and reputation after each event, always the next open one that has been driven least. */
  const career = (events: number, place?: number) => {
    const save = parseSave({});
    const driven = new Map<string, number>();
    return Array.from({ length: events }, () => {
      const next = EVENTS.filter((e) => lockOf(e, save) === null && e.opponents > 0).sort((a, b) => (driven.get(a.id) ?? 0) - (driven.get(b.id) ?? 0))[0]!;
      driven.set(next.id, (driven.get(next.id) ?? 0) + 1);
      ordinary(save, next, place);
      return { credits: save.credits, reputation: save.reputation };
    });
  };
  const after = career(12);
  const hyperPrice = CARS.find((c) => c.model === 'hyper')!.price;
  const first = (price: number, list = after) => list.findIndex((a) => a.credits >= price) + 1;

  it('starts a new player with enough for any car but the hypercar, which is a few events away', () => {
    const { credits } = parseSave({});
    expect(credits).toBe(50_000);
    for (const { model, price } of CARS) if (model !== 'hyper') expect(price, model).toBeLessThan(credits);
    expect(first(hyperPrice)).toBeGreaterThanOrEqual(3);
    expect(first(hyperPrice)).toBeLessThanOrEqual(5);
    // Winning every time is quicker, coming last every time takes longer, but not for ever.
    expect(first(hyperPrice, career(12, 1))).toBeGreaterThanOrEqual(2);
    expect(first(hyperPrice, career(12, 1))).toBeLessThan(first(hyperPrice));
    expect(first(hyperPrice, career(12, 8))).toBeLessThanOrEqual(7);
  });

  it('opens a race on every map after three events, the snow rally first, everything up to the finals after a dozen, and the open class later', () => {
    const open = (events: number) => EVENTS.filter((e) => e.reputation <= (events === 0 ? 0 : after[events - 1]!.reputation));
    expect(open(2).some((e) => e.id === 'whitepine-rally')).toBe(true);
    for (const map of ['city', 'snow', 'highway']) expect(open(3).some((e) => e.modeId === 'race' && loadTrack(e.trackId).map === map), map).toBe(true);
    expect(open(9).length).toBeLessThan(EVENTS.length);
    const later = EVENTS.filter((e) => !open(12).includes(e));
    expect(later.map((e) => e.id)).toEqual(['boulevard-open', 'varnmoor-open', 'ringway-open']);
    for (const e of later) expect(e.reputation, e.id).toBeGreaterThan(event('ringway-finals').reputation);
    expect(career(5, 1)[4]!.reputation).toBeGreaterThan(after[4]!.reputation * 1.4);
  });

  it('pays every event about the same per minute', () => {
    const rates = EVENTS.map((e) => e.reward / e.minutes);
    expect(Math.max(...rates) / Math.min(...rates)).toBeLessThan(1.6);
  });

  it('pays generously: a win by the minute of the event, and the extras in proportion', () => {
    expect(['lantern-cup', 'ringway-grand', 'varnmoor-sprint', 'ringway-finals'].map((id) => event(id).reward)).toEqual([2970, 4190, 4500, 10_380]);
    const extras = reward(parseSave({}), event('lantern-cup'), finished(1), 1, 100, 0.5);
    expect(extras.filter((r) => r.unit === 'credits').map((r) => r.value)).toEqual([2970, 1485, 500, 297]);
    // Credits stay whole numbers.
    expect(reward(parseSave({}), event('lantern-cup'), finished(1), 0, 3, 0).find((r) => r.label === 'Near misses')!.value).toBe(38);
  });

  it('pays a new best by how much better it is', () => {
    const best = (gain: number) => reward(parseSave({}), event('lantern-cup'), finished(1), gain, 0, 0).find((r) => r.label === 'New best')?.value ?? 0;
    expect(best(gainOf(230, undefined))).toBe(Math.round(event('lantern-cup').reward * 0.1));
    expect(best(gainOf(228, 230))).toBeLessThan(best(1) / 5);
    expect(best(0)).toBe(0);
  });

  it('pays nothing for an arrest, and never keeps it as a result', () => {
    const save = parseSave({});
    const busted: Outcome = { ...finished(1), won: false, place: null, headline: { label: 'Bounty', value: 0, unit: 'points' }, counts: false };
    expect(reward(save, event('boulevard-pursuit'), busted, 0, 30, 1)).toEqual([]);
    expect(save.credits).toBe(parseSave({}).credits);
  });
});

describe('Garage', () => {
  it('sells and fits kits that change the car, and remembers them', () => {
    const save = parseSave({ version: SAVE_VERSION, credits: 11_500 });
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
    const save = parseSave({ version: SAVE_VERSION, credits: 30_000 });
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
    const save = parseSave({ version: SAVE_VERSION, credits: 'lots', reputation: -4, parts: [3, 'rims:mesh'], car: { owned: ['engine:street'], fitted: { engine: 'race', brakes: 'stock' }, tuning: { final: 'x' } } });
    expect(save.credits).toBe(50_000);
    expect(save.reputation).toBe(0);
    expect(save.parts).toEqual(['rims:mesh']);
    expect(save.cars.h7!.fitted).toEqual({ brakes: 'stock' });
    expect(save.cars.h7!.tuning).toEqual({});
  });
});

describe('Cars', () => {
  const hatch = CARS.find((c) => c.model === 'hatch')! as { modelled: boolean };
  const { modelled } = hatch;
  afterEach(() => void (hatch.modelled = modelled));

  it('does not sell a car that cannot be drawn yet, but keeps it in the save', () => {
    hatch.modelled = false;
    const save = parseSave({ version: SAVE_VERSION, credits: 10_000, model: 'hatch', cars: { hatch: { config: { number: '42' } } } });
    const { view, actions } = createGarage(save, () => {});
    expect(view.cars.map((c) => c.model)).not.toContain('hatch');
    expect(actions.buyCar('hatch')).toBe(false);
    expect(view.config.model).toBe('h7');
    expect(save.cars.hatch!.config.number).toBe('42');
  });

  it('sells the hatch, and keeps kits and looks apart for each car', () => {
    hatch.modelled = true;
    const save = parseSave({ version: SAVE_VERSION, credits: 14_000 });
    const garage = createGarage(save, () => {});
    const { actions, view } = garage;
    actions.selectCar('hatch');
    expect(view.config.model).toBe('h7');
    expect(actions.buyCar('hyper')).toBe(false);
    expect(actions.buyCar('hatch')).toBe(true);
    expect(save.credits).toBe(6000);
    expect(view.config.model).toBe('hatch');
    expect(garage.current().spec.name).toBe(HATCH.name);
    // What it comes with is paid for.
    expect(view.parts.filter((p) => view.config.parts[p.slot] === p.id).every((p) => p.price === null)).toBe(true);
    expect(actions.fitUpgrade('engine', 'street')).toBe(true);
    actions.saveConfig({ ...view.config, number: '42' });
    const again = createGarage(parseSave(JSON.parse(JSON.stringify(save))), () => {});
    expect(again.view.config).toMatchObject({ model: 'hatch', number: '42' });
    expect(again.current()).toEqual(garage.current());
    actions.selectCar('h7');
    expect(garage.current().spec).toEqual(fit(H7, {}).spec);
    expect(view.config).toMatchObject({ model: 'h7', number: '31' });
  });

  it('drops times from before the finish of the snow stage moved, and no others', () => {
    const bests = { 'whitepine-stage': 200, 'whitepine-rally': 210, 'lantern-cup': 230 };
    expect(parseSave({ version: 4, bests }).bests).toEqual({ 'lantern-cup': 230 });
    expect(parseSave({ version: 5, bests }).bests).toEqual(bests);
  });

  it('takes over the car of older saves', () => {
    const save = parseSave({ version: 3, credits: 7, config: { model: 'h7', number: '55' }, car: { owned: ['engine:street'], fitted: { engine: 'street' }, tuning: {} } });
    expect(save.model).toBe('h7');
    expect(save.cars.h7).toMatchObject({ fitted: { engine: 'street' }, config: { number: '55' } });
    expect(save.cars.hatch).toBeUndefined();
    expect(parseSave({ model: 'hatch' }).model).toBe('h7');
  });

  it('gives every car something it is good at for its price', () => {
    const stock = fit(H7, {});
    const of = Object.fromEntries(CARS.map(({ model, spec }) => [model, measure(fit(spec, {}), stock)])) as Record<string, ReturnType<typeof measure>>;
    // The coupe is faster in a straight line than the other cars of its class.
    for (const other of ['hatch', 'rally']) expect(of['muscle']!.topSpeed).toBeGreaterThan(of[other]!.topSpeed + 5);
    // The GT is worth more than the car everybody starts with, and the hypercar a lot more than that.
    expect(of['gt']!.rating).toBeGreaterThan(of['h7']!.rating + 50);
    expect(of['gt']!.topSpeed).toBeGreaterThan(of['h7']!.topSpeed);
    expect(of['rally']!.rating).toBeGreaterThan(of['hatch']!.rating + 80);
    const track = loadTrack('whitepine');
    const snow = Object.fromEntries(CARS.filter((c) => ['h7', 'hatch', 'rally', 'gt'].includes(c.model)).map(({ model, spec }) => {
      const sim = new Simulation(1, new EventBus(), new TrackSurface(track, () => 0));
      sim.fit(fit(spec, {}));
      sim.reset(1, { s: 20, speed: 0, traffic: 0 });
      sim.mode = 'playing';
      while (sim.player.s < 900 && sim.time < 120) sim.step(SIM_DT, neutral(), true);
      return [model, sim.time];
    })) as Record<string, number>;
    expect(snow['rally']!).toBeLessThan(snow['hatch']!);
    for (const other of ['h7', 'gt']) expect(snow['hatch']!).toBeLessThan(snow[other]!);
  }, 120_000);
  it('makes the hatch slower on asphalt and faster on snow', () => {
    const stock = fit(H7, {});
    const [h7, hatch] = [measure(stock, stock), measure(fit(HATCH, {}), stock)];
    expect(hatch.rating).toBeLessThan(h7.rating - 80);
    expect(hatch.sprint).toBeGreaterThan(h7.sprint + 0.3);
    const track = loadTrack('whitepine');
    const seconds = [H7, HATCH].map((spec) => {
      const sim = new Simulation(1, new EventBus(), new TrackSurface(track, () => 0));
      sim.fit(fit(spec, {}));
      sim.reset(1, { s: 20, speed: 0, traffic: 0 });
      sim.mode = 'playing';
      while (sim.player.s < 1500 && sim.time < 150) sim.step(SIM_DT, neutral(), true);
      return sim.time;
    });
    expect(seconds[1]).toBeLessThan(seconds[0]! * 0.96);
  }, 60_000);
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

  it('rates on stored laps that still match the circuits', () => {
    // Fails after a circuit was rebuilt: store its racing line again then.
    const grip = 1;
    const spec = { ...H7, aero: { ...H7.aero, frontLift: 0, rearLift: 0 } };
    const times = laps({ spec, compound: 'street' }, grip);
    REFERENCE_LAPS.forEach(({ track }, i) => {
      const real = racingLine(loadTrack(track)).for({ ...LAP_CAR, grip: grip * 0.85, power: 210, brakes: 8.4, drag: spec.aero.drag / spec.mass, downforce: 0 }).time;
      expect(Math.abs(times[i]! / real - 1), track).toBeLessThan(0.05);
    });
  });

  it('measures ahead in the menus, and leaves the frames alone while somebody drives', async () => {
    // The garages of other tests have left work behind.
    vi.resetModules();
    const { measureAhead } = await import('../../src/game/career/performance');
    vi.useFakeTimers();
    let asked = 0;
    let driving = true;
    const builds = (function* () {
      for (const lock of [0.41, 0.42]) {
        asked++;
        yield fit({ ...H7, lock }, {});
      }
    })();
    measureAhead(builds, stock, () => driving);
    vi.advanceTimersByTime(20_000);
    expect(asked).toBe(0);
    driving = false;
    vi.advanceTimersByTime(60_000);
    expect(asked).toBe(2);
    vi.useRealTimers();
  }, 60_000);

  it('keeps every event with a limit open to the stock car', () => {
    for (const { limit } of EVENTS) if (limit !== undefined) expect(limit).toBeGreaterThan(base.rating);
  });
});

describe('Garage bars', () => {
  it('have room on both sides for every car, from stock to everything fitted', () => {
    const stock = fit(H7, {});
    const everything = Object.fromEntries(UPGRADES.map(({ id, kits }) => [id, kits.at(-1)!.id]));
    const cars = CARS.flatMap(({ name, spec }) =>
      [{}, { tyres: 'rain' }, everything].map((fitted) => ({ name: `${name} ${JSON.stringify(fitted)}`, figures: measure(fit(spec, fitted), stock) })));
    // What a tuned hypercar may reach: 420 km/h, 2 s, 1.55 g and 22 m. There is none yet.
    cars.push({ name: 'hypercar', figures: { ...cars[0]!.figures, topSpeed: 117, sprint: 2, cornering: 1.55, braking: 22 } });
    for (const { name, figures } of cars) {
      for (const { label, value } of statsOf(figures)) {
        expect(value, `${name}, ${label}`).toBeGreaterThan(0.05);
        expect(value, `${name}, ${label}`).toBeLessThan(0.97);
      }
    }
  });
});
