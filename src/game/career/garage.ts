import type { CarOffer, CarStat, GarageView, PartOffer, TuningGroup, UiActions, UpgradeTrack } from '../../core/ui';
import { PART_CATALOG, PART_SLOTS, type VehicleConfig } from '../../core/vehicleConfig';
import { H7 } from '../car/spec';
import { storeSave, type Save } from '../save';
import { measure, type Build, type Figures } from './performance';
import { build, fit, lockOf, rangeOf, TUNING_GROUPS, TUNING_ITEMS, UPGRADES, type Fitted } from './upgrades';

/** Body parts are looks only, so they cost little. */
const PART_PRICE = 900;

const STOCK = fit(H7, {});

const share = (value: number, low: number, high: number) => Math.min(1, Math.max(0, (value - low) / (high - low)));

/** The bars of the garage, longer is better. */
const statsOf = (f: Figures): CarStat[] => [
  { label: 'Top speed', value: share(f.topSpeed, 65, 105), text: `${Math.round(f.topSpeed * 3.6)} km/h` },
  { label: '0 to 100 km/h', value: 1 - share(f.sprint, 2.2, 6), text: `${f.sprint.toFixed(1)} s` },
  { label: 'Cornering', value: share(f.cornering, 0.7, 1.4), text: `${f.cornering.toFixed(2)} g` },
  { label: 'Braking', value: 1 - share(f.braking, 25, 48), text: `${Math.round(f.braking)} m` },
];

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
  const car = save.car;
  const current = () => build(H7, car.fitted, car.tuning);
  const figures = (of: Build = current()) => measure(of, STOCK);
  const store = () => storeSave(save);
  const owned = (id: string) => car.owned.includes(id);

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
  };

  const listUpgrades = (): UpgradeTrack[] =>
    UPGRADES.map(({ id, label, summary, kits }) => ({
      id, label, summary,
      options: kits.map((kit, i) => {
        const fitted: Fitted = { ...car.fitted, [id]: kit.id };
        let known: Figures | null = null;
        const get = () => (known ??= figures(build(H7, fitted, car.tuning)));
        return {
          id: kit.id, label: kit.label,
          fitted: (car.fitted[id] ?? kits[0]!.id) === kit.id,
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
    const plain = fit(H7, car.fitted).spec;
    const now = current().spec;
    return TUNING_GROUPS.map((group) => ({
      ...group,
      items: TUNING_ITEMS.filter((item) => item.group === group.id).map((item) => {
        const [min, max] = rangeOf(item, plain);
        return { id: item.id, label: item.label, unit: item.unit, min, max, step: item.step, value: item.read(now), stock: item.read(plain), ends: item.ends, locked: lockOf(item, car.fitted) };
      }),
    }));
  };

  const listParts = (): PartOffer[] =>
    PART_SLOTS.flatMap((slot) => PART_CATALOG[slot].map(({ id }, i) => ({ slot, id, price: i === 0 || save.parts.includes(`${slot}:${id}`) ? null : PART_PRICE })));
  let parts = listParts();

  const offer: CarOffer = {
    model: 'h7', name: 'H7', summary: 'Mid-engined, rear-wheel drive, yellow and weathered.', price: null,
    get stats() {
      return statsOf(figures());
    },
    get rating() {
      return figures().rating;
    },
  };

  const view: GarageView = {
    get config() {
      return save.config;
    },
    get credits() {
      return save.credits;
    },
    cars: [offer],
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

  return {
    view,
    current,
    rating: (of) => figures(of).rating,
    actions: {
      saveConfig(config: VehicleConfig) {
        save.config = structuredClone(config);
        store();
      },
      buyCar: () => false,
      selectCar: () => {},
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
          car.owned.push(key);
        }
        car.fitted[trackId] = optionId;
        refresh();
        return true;
      },
      tune(itemId, value) {
        const item = TUNING_ITEMS.find((t) => t.id === itemId);
        if (!item || !Number.isFinite(value) || lockOf(item, car.fitted) !== null) return;
        const [min, max] = rangeOf(item, fit(H7, car.fitted).spec);
        car.tuning[itemId] = Math.min(max, Math.max(min, value));
        refresh();
      },
      resetTuning(groupId) {
        for (const item of TUNING_ITEMS) if (groupId === undefined || item.group === groupId) delete car.tuning[item.id];
        refresh();
      },
    },
  };
}
