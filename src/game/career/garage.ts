import type { CarOffer, CarStat, GarageView, PartOffer, TuningGroup, UiActions, UpgradeTrack } from '../../core/ui';
import { defaultVehicleConfig, PART_CATALOG, PART_SLOTS, type VehicleConfig, type VehicleModelId } from '../../core/vehicleConfig';
import { carOf, CARS, H7 } from '../car/cars';
import type { CarSpec } from '../car/spec';
import { parseCar, storeSave, type Save } from '../save';
import { measure, measureAhead, type Build, type Figures } from './performance';
import { build, fit, lockOf, rangeOf, TUNING_GROUPS, TUNING_ITEMS, UPGRADES, type Fitted } from './upgrades';

/** Body parts are looks only, so they cost little. */
const PART_PRICE = 900;

const STOCK = fit(H7, {});

const share = (value: number, low: number, high: number) => Math.min(1, Math.max(0, (value - low) / (high - low)));

/** The bars of the garage, longer is better. The ends leave room for every planned car, from the hatch to a tuned hypercar. */
export const statsOf = (f: Figures): CarStat[] => [
  { label: 'Top speed', value: share(f.topSpeed, 45, 125), text: `${Math.round(f.topSpeed * 3.6)} km/h`, speed: f.topSpeed },
  { label: '0 to 100 km/h', value: 1 - share(f.sprint, 1.6, 7), text: `${f.sprint.toFixed(1)} s` },
  { label: 'Cornering', value: share(f.cornering, 0.6, 1.7), text: `${f.cornering.toFixed(2)} g` },
  { label: 'Braking', value: 1 - share(f.braking, 20, 50), text: `${Math.round(f.braking)} m` },
];

/** In the order of `statsOf`. */
const STRENGTHS = ['High top speed', 'Straight lines', 'Fast bends', 'Short stops'] as const;

/** What a car is for: the figure in which it stands out most among these cars. All in the order of `statsOf`, higher is better. */
export function strengthOf(car: readonly number[], all: readonly (readonly number[])[]): string {
  const lead = car.map((value, i) => {
    const others = all.map((c) => c[i]!);
    const [low, high] = [Math.min(...others), Math.max(...others)];
    return high > low ? (value - low) / (high - low) : 0;
  });
  return STRENGTHS[lead.indexOf(Math.max(...lead))]!;
}

type GarageActions = Required<Pick<UiActions, 'saveConfig' | 'buyCar' | 'buyPart' | 'fitUpgrade' | 'tune' | 'resetTuning' | 'selectCar'>>;

export interface Garage {
  readonly view: GarageView;
  readonly actions: GarageActions;
  /** The car to drive. */
  current(): Build;
  rating(of?: Build): number;
}

/** Credits, kits, settings and body parts of the player's car. `changed` is told whenever the car drives differently. */
export function createGarage(save: Save, changed: (car: Build) => void): Garage {
  const car = () => save.cars[save.model]!;
  const base = () => carOf(save.model).spec;
  const buildOf = (model: VehicleModelId): Build => {
    const { fitted, tuning } = save.cars[model] ?? { fitted: {}, tuning: {} };
    return build(carOf(model).spec, fitted, tuning);
  };
  const current = () => buildOf(save.model);
  const figures = (of: Build = current()) => measure(of, STOCK);
  const store = () => storeSave(save);
  const owned = (id: string) => car().owned.includes(id);

  const pay = (price: number): boolean => {
    if (price > save.credits) return false;
    save.credits -= price;
    return true;
  };

  /** Lists are rebuilt after a change only: the garage reads them often. */
  let upgrades: UpgradeTrack[] | null = null;
  let tuning: TuningGroup[] | null = null;
  const refresh = () => {
    upgrades = tuning = null;
    store();
    changed(current());
    prepare();
  };

  /** The cars the garage is about to show: this one, the others, and this one with every other kit. */
  function* soon(): Generator<Build> {
    yield current();
    for (const { model, spec } of CARS) {
      yield buildOf(model);
      yield fit(spec, {});
    }
    for (const { id, kits } of UPGRADES) for (const kit of kits) yield build(base(), { ...car().fitted, [id]: kit.id }, car().tuning);
  }
  const prepare = () => measureAhead(soon(), STOCK);

  const listUpgrades = (): UpgradeTrack[] =>
    UPGRADES.map(({ id, label, summary, kits }) => ({
      id, label, summary,
      options: kits.map((kit, i) => {
        const fitted: Fitted = { ...car().fitted, [id]: kit.id };
        let known: Figures | null = null;
        const get = () => (known ??= figures(build(base(), fitted, car().tuning)));
        return {
          id: kit.id, label: kit.label,
          fitted: (car().fitted[id] ?? kits[0]!.id) === kit.id,
          price: i === 0 || owned(`${id}:${kit.id}`) ? null : kit.price,
          // Measured only when somebody looks.
          get rating() {
            return get().rating;
          },
          get stats() {
            return statsOf(get());
          },
        };
      }),
    }));

  const listTuning = (): TuningGroup[] => {
    const plain = fit(base(), car().fitted).spec;
    const now = current().spec;
    return TUNING_GROUPS.map((group) => ({
      ...group,
      items: TUNING_ITEMS.filter((item) => item.group === group.id).map((item) => {
        const [min, max] = rangeOf(item, plain);
        return { id: item.id, label: item.label, unit: item.unit, min, max, step: item.step, value: item.read(now), stock: item.read(plain), ends: item.ends, locked: lockOf(item, car().fitted) };
      }),
    }));
  };

  const listParts = (): PartOffer[] =>
    PART_SLOTS.flatMap((slot) => PART_CATALOG[slot].map(({ id }, i) => ({ slot, id, price: i === 0 || defaultVehicleConfig(save.model).parts[slot] === id || save.parts.includes(`${slot}:${id}`) ? null : PART_PRICE })));
  let parts = listParts();

  /** As they leave the shop, so that kits do not change what a car is for. */
  const stockStats = (spec: CarSpec) => statsOf(figures(fit(spec, {}))).map((s) => s.value);
  const onSnow = (spec: CarSpec) => spec.tyres.snow === 'studded';

  const cars = CARS.filter((c) => c.modelled).map(({ model, name, summary, price }): CarOffer => ({
    model, name, summary,
    get price() {
      return save.cars[model] ? null : price;
    },
    get strength() {
      const { spec } = carOf(model);
      if (onSnow(spec)) return 'Best on snow';
      return strengthOf(stockStats(spec), CARS.filter((c) => c.modelled && !onSnow(c.spec)).map((c) => stockStats(c.spec)));
    },
    get stats() {
      return statsOf(figures(buildOf(model)));
    },
    get rating() {
      return figures(buildOf(model)).rating;
    },
  }));

  const select = (model: VehicleModelId) => {
    if (!save.cars[model] || carOf(model).model !== model) return;
    save.model = model;
    // A part that one car comes with has to be bought for another.
    parts = listParts();
    refresh();
  };

  const view: GarageView = {
    get config() {
      return car().config;
    },
    get credits() {
      return save.credits;
    },
    cars,
    get parts() {
      return parts;
    },
    get rating() {
      return figures().rating;
    },
    get stats() {
      return statsOf(figures());
    },
    get upgrades() {
      return (upgrades ??= listUpgrades());
    },
    get tuning() {
      return (tuning ??= listTuning());
    },
  };

  prepare();

  return {
    view,
    current,
    rating: (of) => figures(of).rating,
    actions: {
      saveConfig(config: VehicleConfig) {
        // The look belongs to the car it was made for.
        const owner = save.cars[config.model];
        if (!owner) return;
        owner.config = structuredClone(config);
        store();
      },
      buyCar(model) {
        const offered = CARS.find((c) => c.model === model);
        if (!offered?.modelled) return false;
        if (!save.cars[model]) {
          if (!pay(offered.price)) return false;
          save.cars[model] = parseCar(model, {});
        }
        select(model);
        return true;
      },
      selectCar: select,
      buyPart(slot, id) {
        const part = parts.find((p) => p.slot === slot && p.id === id);
        if (!part) return false;
        if (part.price === null) return true;
        if (!pay(part.price)) return false;
        save.parts.push(`${slot}:${id}`);
        parts = listParts();
        store();
        return true;
      },
      fitUpgrade(trackId, optionId) {
        const kits = UPGRADES.find((u) => u.id === trackId)?.kits;
        const kit = kits?.find((k) => k.id === optionId);
        if (!kits || !kit) return false;
        const key = `${trackId}:${optionId}`;
        if (kit !== kits[0] && !owned(key)) {
          if (!pay(kit.price)) return false;
          car().owned.push(key);
        }
        car().fitted[trackId] = optionId;
        refresh();
        return true;
      },
      tune(itemId, value) {
        const item = TUNING_ITEMS.find((t) => t.id === itemId);
        if (!item || !Number.isFinite(value) || lockOf(item, car().fitted) !== null) return;
        const [min, max] = rangeOf(item, fit(base(), car().fitted).spec);
        car().tuning[itemId] = Math.min(max, Math.max(min, value));
        refresh();
      },
      resetTuning(groupId) {
        for (const item of TUNING_ITEMS) if (groupId === undefined || item.group === groupId) delete car().tuning[item.id];
        refresh();
      },
    },
  };
}
