import type { PerspectiveCamera } from 'three';
import type { VehiclesModule } from '../core/types';
import type { CarOffer, CarStat, SHIPPED, TuningItem, UpgradeOption } from '../core/ui';
import { PLAYER_SPECS } from '../core/vehicleSpecs';
import {
  defaultVehicleConfig, FACTORY_GLASS, FACTORY_HEAD, FACTORY_INTERIOR, FACTORY_RIMS, FACTORY_WHEEL_COLORS, KIT_SLOTS, kitDesign, kitFor, LIVERIES, PAINT_FINISHES, PART_CATALOG, rimsFor, spoilerDesign, spoilersFor, WHEEL_SLOTS,
  type HexColor, type InteriorZone, type KitSlot, type PaintFinish, type PaintZone, type PartSlot, type SpoilerFinish, type VehicleConfig, type VehicleModelId,
} from '../core/vehicleConfig';
import { choice, slider, stepper, Tabs, type Control } from './controls';
import { h, Ticks } from './dom';
import { ratingText, speedUnit, speedValue, thousands, type Units } from './format';
import { heading, item, type MenuHost, type Screen } from './screens';

const ZONES: readonly (readonly [PaintZone, string])[] = [['primary', 'Body'], ['secondary', 'Panels'], ['accent', 'Stripes'], ['trim', 'Trim']];

/** Chosen to look right under the street lamps: nothing fluorescent. */
export const COLORS: readonly (readonly [HexColor, string])[] = [
  ['#e9e5d8', 'Works white'], ['#17402f', 'Works green'], ['#7fae96', 'Sage'], ['#d9761a', 'Rust orange'], ['#c23a1e', 'Signal red'], ['#7d1a1f', 'Wine red'], ['#8a4a5e', 'Old rose'], ['#4d3a63', 'Plum'],
  ['#24407a', 'Harbour blue'], ['#2f7fa3', 'Rain blue'], ['#1f6f68', 'Petrol'], ['#2c5b34', 'Racing green'], ['#7c8a3c', 'Moss'], ['#b39b6b', 'Sand'],
  ['#b8bdbf', 'Silver'], ['#7f878b', 'Steel'], ['#454b4f', 'Graphite'], ['#1c2023', 'Asphalt'], ['#0b0c0e', 'Black'],
];
const LAMPS: readonly (readonly [HexColor, string])[] = [
  ['#ff2a10', 'Red'], ['#ff5a1e', 'Orange'], ['#ffb03a', 'Amber'], ['#ff3b6b', 'Pink'], ['#ffffff', 'White'],
];
/** Null is the factory's. */
const HEADS: readonly (readonly [HexColor | null, string])[] = [
  [null, 'Factory'], ['#ffd49a', 'Warm white'], ['#ffc21a', 'Yellow'], ['#8cc4ff', 'Ice blue'],
];
const GLOWS: readonly (readonly [HexColor, string])[] = [
  ['#000000', 'Off'], ['#ff2a10', 'Red'], ['#ff7a14', 'Orange'], ['#1ee05a', 'Green'], ['#14c8ff', 'Cyan'], ['#2450ff', 'Blue'], ['#8a2cff', 'Purple'], ['#ff2a8a', 'Pink'], ['#e8f0ff', 'White'],
];
const TINTS: readonly (readonly [HexColor | null, string])[] = [
  [null, 'Factory'], ['#c4ccd4', 'Silver'], ['#2a62c0', 'Blue'], ['#238a7a', 'Teal'], ['#b8913f', 'Gold'], ['#b0362a', 'Red'], ['#6a3fb0', 'Purple'],
];
const CABIN: readonly (readonly [HexColor | null, string])[] = [
  [null, 'Factory'], ['#08080a', 'Black'], ['#5a6066', 'Grey'], ['#e0d6bd', 'Cream'], ['#b98a54', 'Tan'], ['#7a3f1e', 'Saddle brown'], ['#9a141c', 'Red'], ['#1f4aa0', 'Blue'], ['#1f6a42', 'Green'],
];
const BELTS: readonly (readonly [HexColor | null, string])[] = [
  [null, 'Factory'], ['#d9761a', 'Rust orange'], ['#e8b81c', 'Amber'], ['#2458c0', 'Harbour blue'], ['#23804a', 'Racing green'], ['#b8bdbf', 'Silver'], ['#e9e5d8', 'Works white'], ['#0b0c0e', 'Black'],
];

const FINISHES: readonly (readonly [SpoilerFinish, string])[] = [['body', 'Body colour'], ['black', 'Black'], ['carbon', 'Carbon']];

/** Null is the factory's. */
const RIM_COLORS: readonly (readonly [HexColor | null, string])[] = [
  [null, 'Factory'], ['#c2c6c9', 'Bright silver'], ['#e9e5d8', 'Works white'], ['#454b4f', 'Graphite'], ['#0b0c0e', 'Black'],
  ['#b8913f', 'Gold'], ['#8a5a32', 'Bronze'], ['#c23a1e', 'Signal red'], ['#24407a', 'Harbour blue'], ['#2c5b34', 'Racing green'],
];
const CALIPER_COLORS: readonly (readonly [HexColor | null, string])[] = [
  [null, 'Factory'], ['#d9761a', 'Rust orange'], ['#e0b21c', 'Amber'], ['#24407a', 'Harbour blue'], ['#2c5b34', 'Racing green'],
  ['#8a5a32', 'Bronze'], ['#b8bdbf', 'Silver'], ['#e9e5d8', 'Works white'], ['#1c2023', 'Asphalt'],
];

/** Where the camera goes to show one thing: around the car, or in the driver's seat (see GarageShowroom.sit). */
interface Shot {
  readonly yaw: number;
  readonly pitch: number;
  readonly zoom?: number;
  readonly seat?: boolean;
}
/** Beside the car, a little towards the front. */
const WHEEL_VIEW: Shot = { yaw: 1.95, pitch: 0.07, zoom: 0.85 };
const NOSE_VIEW: Shot = { yaw: 2.6, pitch: 0.12, zoom: 0.85 };
const TAIL_VIEW: Shot = { yaw: 0.6, pitch: 0.2, zoom: 0.9 };
/** Low and close, where the body kit's parts are. */
const KIT_LINES: Readonly<Record<KitSlot, readonly [label: string, view: Shot]>> = {
  frontBumper: ['Front add-on', { yaw: 2.55, pitch: 0.07, zoom: 0.72 }],
  sideSkirts: ['Side skirts', { yaw: 1.9, pitch: 0.05, zoom: 0.8 }],
  rearBumper: ['Rear diffuser', { yaw: 0.45, pitch: 0.02, zoom: 0.72 }],
};
const SIDE_VIEW: Shot = { yaw: Math.PI / 2, pitch: 0.035, zoom: 0.9 };
const GLASS_VIEW: Shot = { yaw: 2.1, pitch: 0.16, zoom: 0.85 };
const GLOW_VIEW: Shot = { yaw: 1.85, pitch: 0.2 };
const SEAT_VIEW: Shot = { yaw: -0.3, pitch: 0.34, seat: true };
/** The pages that keep the car still, and what they show of it. */
const PAGE_VIEWS: Readonly<Record<string, Shot>> = { Wheels: WHEEL_VIEW, Body: TAIL_VIEW, Lights: NOSE_VIEW, Interior: SEAT_VIEW };

/** Whether black reads better than white on a colour. */
const light = (color: string): boolean => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
  return r! * 0.299 + g! * 0.587 + b! * 0.114 > 140;
};

const word = (id: string): string => id.charAt(0).toUpperCase() + id.slice(1);

/** A row of colours, the last one for any other colour. A null colour stands for the factory's. */
function swatches<C extends HexColor | null>(label: string, colors: readonly (readonly [C, string])[], get: () => C, set: (color: C) => void, factory: () => HexColor): Control {
  const el = h('div', { class: 'swatches', role: 'group', 'aria-label': label });
  const chosen = h('output');
  const buttons = colors.map(([color, name]) => {
    const shown = color ?? factory();
    const button = h('button', { type: 'button', class: color === null ? 'swatch factory' : 'swatch', style: `--color:${shown};--mark:${light(shown) ? '#08090b' : '#fff'}`, 'aria-label': name });
    button.addEventListener('click', () => {
      set(color);
      refresh();
    });
    return button;
  });
  const other = h('input', { type: 'color', class: 'swatch', 'aria-label': 'Another colour' });
  other.addEventListener('input', () => {
    set(other.value as C);
    refresh();
  });
  el.append(...buttons, other);
  const refresh = () => {
    const now = get();
    buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(colors[i]![0] === now)));
    chosen.textContent = colors.find(([color]) => color === now)?.[1] ?? (now === factory() ? 'Factory colour' : 'Own colour');
    other.value = now ?? factory();
  };
  refresh();
  return { el: h('div', { class: 'color-row' }, h('div', { class: 'color-name' }, h('span', { class: 'name' }, label), chosen), el), refresh };
}

/** How far away the camera has to be for the car to fit at this angle. `room` is half the width it may take up, at a distance of one metre. */
export function reach(model: VehicleModelId, yaw: number, room: number): number {
  const { length, width } = PLAYER_SPECS[model];
  const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
  return Math.max(...[-0.5, 0.5].flatMap((x) => [-0.5, 0.5].map((z) => Math.abs(x * width * cos - z * length * sin) / room + x * width * sin + z * length * cos)));
}

const COUNT = 24;

/** Old value, arrow, new value. */
const step = (from: string, to: string, better: boolean) => [h('i', {}, `${from} → `), h('b', { class: better ? 'better' : 'worse' }, to)];

/** The car's figures, and what a kit would change about them. */
class Stats {
  readonly el = h('div', { class: 'stats' });

  constructor(private readonly units: () => Units) {}

  show(rating: number | null, stats: readonly CarStat[], next: UpgradeOption | null, about = ''): void {
    const read = ({ speed, text }: CarStat) => (speed === undefined ? text : `${speedValue(speed, this.units())} ${speedUnit(this.units())}`);
    const rows = stats.map((stat, i) => {
      const after = next?.stats[i] ?? stat;
      const change = after.value - stat.value;
      const changed = read(after) !== read(stat);
      const ticks = new Ticks(COUNT);
      let kept = Math.round(Math.min(stat.value, after.value) * COUNT);
      let lit = Math.round(Math.max(stat.value, after.value) * COUNT);
      // A change that can be read must also be seen.
      if (changed && lit === kept) {
        if (lit < COUNT) lit++;
        else kept--;
      }
      ticks.set(lit / COUNT);
      ticks.el.style.setProperty('--kept', String(kept));
      if (changed) ticks.el.setAttribute('data-change', change > 0 ? 'up' : 'down');
      return h('div', {}, h('span', {}, stat.label), ticks.el, h('span', {}, ...(changed ? step(read(stat), read(after), change > 0) : [read(stat)])));
    });
    const title = rating === null ? [] : [h('h3', {}, ...(next && next.rating !== rating ? step(ratingText(rating), ratingText(next.rating), next.rating > rating) : [ratingText(rating)]))];
    this.el.replaceChildren(...title, ...(about ? [h('p', {}, about)] : []), ...rows);
  }
}

export function garageScreen(host: MenuHost, vehicles: VehiclesModule, camera: PerspectiveCamera, shipped: typeof SHIPPED, calm: () => boolean): Screen {
  const { view, actions } = host;
  const stats = new Stats(() => host.preferences.units);
  const credits = h('p', { class: 'credits' });
  const buy = h('button', { type: 'button', class: 'item buy', 'data-enter': 'Buy' });
  /** The offer in words, with the key that takes it where the line in hand is the one it can be taken from. */
  const wording = h('span');
  let words = '';
  /** The line on which Enter buys what is on offer. */
  let seller: HTMLElement | null = null;
  const partLines = new Map<PartSlot, HTMLElement>();
  const header = h('header', {});
  const aside = h('aside', { class: 'garage-side' }, credits, stats.el, buy);
  const body = h('div', { class: 'garage-body' });
  let tabs = new Tabs();
  let controls: Control[] = [];
  let draft: VehicleConfig = structuredClone(view.garage.config);
  let purchase: (() => boolean) | null = null;
  /** The car on screen, when it is only being looked at. */
  let previewing: VehicleModelId | null = null;
  let current: HTMLElement | null = null;
  let settled = 0;
  /** The part that was looked at last, which is the one on offer when several are not paid for. */
  let lastSlot: PartSlot | null = null;
  /** Buys what is on offer. True when something was on offer, bought or not. */
  const buyNow = (): boolean => {
    if (!purchase) return false;
    if (purchase()) build();
    return true;
  };
  buy.addEventListener('click', buyNow);

  /* The car turns slowly until the player takes hold of it. */
  let yaw = 2.5;
  let pitch = 0.16;
  let zoom = 1;
  let heldUntil = 0;
  /** What the camera has been asked to show, or null for a car that turns by itself. */
  let shot: Shot | null = null;
  /** Set while the camera is on its way there. */
  let turning = false;
  /** The driver's head, while the camera is in the seat. */
  let head = { yaw: SEAT_VIEW.yaw, pitch: SEAT_VIEW.pitch };
  const hold = (now: number) => {
    heldUntil = now + 6000;
    turning = false;
  };
  const show = (next: Shot | null) => {
    if (next?.seat) head = { yaw: next.yaw, pitch: next.pitch };
    else if (next && next !== shot) turning = true;
    shot = next;
  };
  const turnHead = (yawBy: number, pitchBy: number) => {
    head.yaw = Math.min(1.9, Math.max(-1.9, head.yaw + yawBy));
    head.pitch = Math.min(0.8, Math.max(-0.2, head.pitch + pitchBy));
  };
  /** A control that turns the camera to what it changes: when it is taken in hand, and when it changes something. */
  const viewed = (view: Shot, control: Control): Control => {
    for (const type of ['focus', 'focusin', 'click', 'adjust']) control.el.addEventListener(type, () => show(view));
    return control;
  };

  const writeOffer = () => {
    const here = !buy.hasAttribute('disabled') && (document.activeElement === seller || document.activeElement === buy);
    wording.replaceChildren(...(here ? [h('kbd', {}, host.selectKey), ' '] : []), words);
  };

  const offer = (price: number | null, name: string, run: (() => boolean) | null, line: HTMLElement | null = null) => {
    purchase = run;
    buy.hidden = run === null;
    seller?.removeAttribute('data-enter');
    seller = run && line;
    if (run !== null) {
      const short = price !== null && view.garage.credits !== null && price > view.garage.credits;
      words = short ? `Need ${thousands(price - view.garage.credits!)} cr more` : `Buy ${name}`;
      buy.replaceChildren(wording, h('span', {}, `${thousands(price ?? 0)} cr`));
      buy.toggleAttribute('disabled', short);
      seller?.setAttribute('data-enter', short ? '' : 'Buy');
      writeOffer();
    }
    host.refreshHints();
    if (run === null) return;
    // The list may have just got shorter under the line in hand.
    if (body.contains(document.activeElement)) document.activeElement!.scrollIntoView({ block: 'nearest' });
  };
  const showStats = (next: UpgradeOption | null = null) =>
    stats.show(view.garage.rating ?? null, view.garage.stats ?? [], next);

  /** Measuring the car takes a moment, so it waits until the slider rests. */
  const measureSoon = () => {
    clearTimeout(settled);
    settled = window.setTimeout(showStats, 250);
  };

  /** A part on the car that is not paid for. */
  const unpaid = () => {
    const open = view.garage.parts.filter((p) => p.price !== null && draft.parts[p.slot] === p.id);
    return open.find((p) => p.slot === lastSlot) ?? open[0];
  };
  const partName = (slot: PartSlot, id: string) => {
    const label = PART_CATALOG[slot].find((o) => o.id === id)?.label ?? id;
    if (slot === 'rimSize') return 'larger rims';
    if (slot === 'ride') return `${label.toLowerCase()} ride height`;
    if (slot === 'spoiler') return id === 'none' ? 'spoiler removal' : label.toLowerCase();
    if ((KIT_SLOTS as readonly string[]).includes(slot)) return label.toLowerCase();
    return slot === 'rims' || slot === 'tyres' ? `${label} ${slot}` : label;
  };
  /** The car as it may be kept: what is only being looked at goes back to what is saved. */
  const paid = (): VehicleConfig => {
    const out = structuredClone(draft);
    for (const p of view.garage.parts) {
      if (p.price !== null && out.parts[p.slot] === p.id) (out.parts as Record<PartSlot, string>)[p.slot] = view.garage.config.parts[p.slot];
    }
    return out;
  };
  const showCredits = () => {
    const money = view.garage.credits;
    credits.textContent = money === null ? '' : `${thousands(money)} cr`;
  };
  const apply = () => {
    vehicles.applyConfig(draft);
    actions.saveConfig(paid());
    const open = unpaid();
    if (!open) {
      offer(null, '', null);
      return;
    }
    offer(open.price, partName(open.slot, open.id), () => {
      if (!actions.buyPart(open.slot, open.id)) return false;
      apply();
      controls.forEach((c) => c.refresh());
      showCredits();
      // The page stays as it is, with anything else that is being looked at.
      return false;
    }, partLines.get(open.slot));
  };
  const edit = <T>(set: (value: T) => void) => (value: T) => {
    set(value);
    apply();
  };

  const page = (name: string, parts: readonly Control[]) => {
    if (parts.length === 0) return;
    controls.push(...parts);
    tabs.add(name, h('div', { class: 'page' }, ...parts.map((p) => p.el)));
  };

  function carPage(): Control[] {
    const { cars } = view.garage;
    if (!shipped.models || cars.length < 2) return [];
    const about = (car: CarOffer, missing: number) => (missing > 0 ? `${car.summary} You need ${thousands(missing)} cr more.` : car.summary);
    return cars.map((car) => {
      const el = item(car.name, () => {
        if (car.price === null) actions.selectCar?.(car.model);
        else if (!actions.buyCar(car.model)) return;
        build();
      }, car.strength);
      const missing = car.price === null || view.garage.credits === null ? 0 : car.price - view.garage.credits;
      const driven = car.model === view.garage.config.model;
      el.classList.add('car');
      el.append(
        h('span', { class: 'rating' }, car.rating == null ? '' : ratingText(car.rating)),
        h('small', { class: 'cost' }, driven ? 'On the road' : car.price === null ? 'Yours' : `${thousands(car.price)} cr`),
      );
      if (driven) {
        current = el;
        el.setAttribute('aria-current', 'true');
      }
      if (missing > 0) el.setAttribute('aria-disabled', 'true');
      el.setAttribute('data-enter', car.price === null ? 'Select' : missing > 0 ? '' : 'Buy');
      el.addEventListener('focus', () => {
        previewing = car.model === draft.model ? null : car.model;
        vehicles.applyConfig(previewing ? defaultVehicleConfig(previewing) : draft);
        stats.show(car.rating ?? null, car.stats, null, about(car, missing));
      });
      return { el, refresh() {} };
    });
  }

  function paintPage(): Control[] {
    if (!shipped.paint) return [];
    let zone: PaintZone = 'primary';
    const color = swatches('Colour', COLORS, () => draft.paint[zone].color, edit((v) => (draft.paint[zone].color = v)), () => defaultVehicleConfig(draft.model).paint[zone].color);
    const finish = choice('Finish', PAINT_FINISHES.map((f) => [f, word(f)] as const), () => draft.paint[zone].finish, edit((v) => (draft.paint[zone].finish = v)));
    return [
      choice('Paint', ZONES, () => zone, (v) => {
        zone = v;
        color.refresh();
        finish.refresh();
      }),
      color,
      ...(shipped.finish ? [finish] : []),
      ...(shipped.colors ? [viewed(GLASS_VIEW, swatches('Window tint', TINTS, chosen(() => draft.glass, FACTORY_GLASS), edit((v) => (draft.glass = v ?? FACTORY_GLASS)), () => FACTORY_GLASS))] : []),
      ...(shipped.wear ? [slider('Wear', () => draft.wear, edit((v) => (draft.wear = v)), { note: 'For looks only.' })] : []),
      reset('Reset to factory paint', () => {
        const { paint, glass, wear } = defaultVehicleConfig(draft.model);
        Object.assign(draft, { paint, glass, wear });
      }),
    ];
  }

  /** A colour that is the factory's own while it is `factory`, as swatches() wants it: null. */
  const chosen = (get: () => HexColor, factory: HexColor) => () => (get() === factory ? null : get());

  function reset(label: string, run: () => void): Control {
    return {
      el: item(label, () => {
        run();
        apply();
        controls.forEach((c) => c.refresh());
      }),
      refresh() {},
    };
  }

  function lightsPage(): Control[] {
    if (!shipped.colors) return [];
    const { lights } = defaultVehicleConfig();
    return [
      viewed(NOSE_VIEW, swatches('Headlamps', HEADS, chosen(() => draft.head, FACTORY_HEAD), edit((v) => (draft.head = v ?? FACTORY_HEAD)), () => FACTORY_HEAD)),
      viewed(TAIL_VIEW, swatches('Tail lamps', LAMPS, () => draft.lights, edit((v) => (draft.lights = v)), () => lights)),
      viewed(GLOW_VIEW, swatches('Underglow', GLOWS, () => draft.glow, edit((v) => (draft.glow = v)), () => '#000000')),
      reset('Factory lights', () => {
        const { head, lights, glow } = defaultVehicleConfig(draft.model);
        Object.assign(draft, { head, lights, glow });
      }),
    ];
  }

  function interiorPage(): Control[] {
    if (!shipped.colors) return [];
    const zone = (name: InteriorZone, label: string, colors: typeof CABIN) =>
      swatches(label, colors, chosen(() => draft.interior[name], FACTORY_INTERIOR[name]), edit((v) => (draft.interior[name] = v ?? FACTORY_INTERIOR[name])), () => FACTORY_INTERIOR[name]);
    return [
      zone('dash', 'Dashboard and panels', CABIN),
      zone('leather', 'Leather', CABIN),
      zone('belt', 'Belts and door pulls', BELTS),
      reset('Factory interior', () => (draft.interior = defaultVehicleConfig(draft.model).interior)),
    ];
  }

  function liveryPage(): Control[] {
    return [
      ...(shipped.livery ? [choice('Livery', LIVERIES.map((l) => [l, l === 'none' ? 'Plain' : word(l)] as const), () => draft.livery, edit((v) => (draft.livery = v)))] : []),
      ...(shipped.number
        ? [stepper('Number', { min: -1, max: 99, step: 1 }, () => (draft.number === '' ? -1 : Number(draft.number)), edit((v) => (draft.number = v < 0 ? '' : String(v).padStart(2, '0'))),
            (v) => (v < 0 ? 'None' : String(v).padStart(2, '0')))]
        : []),
    ];
  }

  /** A choice of parts for one slot, with the price of the one shown. */
  function partChoice(slot: PartSlot, label: string, options: readonly (readonly [string, string])[], note = '', changed: () => void = () => {}): Control {
    const control = choice(label, options, () => draft.parts[slot], edit((id) => {
      lastSlot = slot;
      (draft.parts as Record<PartSlot, string>)[slot] = id;
      changed();
    }), note, () => unpaid()?.slot === slot && buyNow(), () => {
      const price = view.garage.parts.find((p) => p.slot === slot && p.id === draft.parts[slot])?.price ?? null;
      return price === null ? '' : `${thousands(price)} cr`;
    });
    control.el.addEventListener('focus', () => {
      lastSlot = slot;
      if (unpaid()) apply();
    });
    partLines.set(slot, control.el);
    return control;
  }

  const options = (slot: PartSlot) => PART_CATALOG[slot].map((o) => [o.id as string, o.label] as const);

  function bodyPage(): Control[] {
    if (!shipped.parts) return [];
    // The other parts of the catalogue have no shapes yet.
    const spoilers = spoilersFor(draft.model).map((o) => [o.id, o.label] as const);
    // Only what is built in code can be finished otherwise, so the line comes and goes with it.
    const finish = choice('Spoiler finish', FINISHES, () => draft.spoilerFinish, edit((v) => (draft.spoilerFinish = v)));
    const finished = viewed(TAIL_VIEW, { el: finish.el, refresh: () => {
      finish.refresh();
      finish.el.hidden = spoilerDesign(draft) === null;
    } });
    finished.refresh();
    const kitFinish = choice('Body kit finish', FINISHES, () => draft.kitFinish, edit((v) => (draft.kitFinish = v)));
    const kitFinished: Control = { el: kitFinish.el, refresh: () => {
      kitFinish.refresh();
      kitFinish.el.hidden = KIT_SLOTS.every((slot) => kitDesign(draft, slot) === null);
    } };
    kitFinished.refresh();
    const kit = KIT_SLOTS.flatMap((slot) => {
      const offered = kitFor(draft.model, slot).map((o) => [o.id as string, o.label] as const);
      if (offered.length < 2) return [];
      const [label, view] = KIT_LINES[slot];
      return [viewed(view, partChoice(slot, label, offered, 'Looks only. Handling stays the same.', () => kitFinished.refresh()))];
    });
    // The finish shows the part looked at last, if it is fitted, or else one that is.
    for (const type of ['focus', 'focusin', 'click', 'adjust']) {
      kitFinished.el.addEventListener(type, () => {
        const fitted = KIT_SLOTS.filter((slot) => kitDesign(draft, slot) !== null);
        show(KIT_LINES[fitted.find((slot) => slot === lastSlot) ?? fitted[0] ?? 'frontBumper'][1]);
      });
    }
    return [
      viewed(TAIL_VIEW, partChoice('spoiler', 'Spoiler', spoilers, 'Looks only. Handling stays the same.', () => finished.refresh())),
      finished,
      ...kit,
      kitFinished,
      viewed(SIDE_VIEW, partChoice('ride', 'Ride height', options('ride'), 'Looks only. Handling stays the same.')),
    ];
  }

  function wheelsPage(): Control[] {
    if (!shipped.wheels) return [];
    const own = PART_CATALOG.rims.find((o) => o.id === FACTORY_RIMS[draft.model])!.label.toLowerCase();
    const rims = rimsFor(draft.model).map((o) => [o.id as string, o.id === 'stock' ? `Factory ${own}` : o.label] as const);
    const rimColor = swatches('Rim colour', RIM_COLORS, () => draft.wheelPaint.rim?.color ?? null, edit((color) => {
      draft.wheelPaint.rim = color === null ? null : { color, finish: draft.wheelPaint.rim?.finish ?? 'metallic' };
      rimFinish.refresh();
    }), () => FACTORY_WHEEL_COLORS.rim);
    const rimFinish = choice<PaintFinish | 'factory'>('Rim finish', [['factory', 'Factory'], ...PAINT_FINISHES.map((f) => [f, word(f)] as const)],
      () => draft.wheelPaint.rim?.finish ?? 'factory',
      edit((finish) => {
        draft.wheelPaint.rim = finish === 'factory' ? null : { color: draft.wheelPaint.rim?.color ?? FACTORY_WHEEL_COLORS.rim, finish };
        rimColor.refresh();
      }));
    return [
      partChoice('rims', 'Rims', rims),
      partChoice('rimSize', 'Rim size', options('rimSize')),
      partChoice('tyres', 'Tyres', options('tyres'), 'Looks only. Grip comes from the kits under Upgrades.'),
      rimColor,
      rimFinish,
      swatches('Brake calipers', CALIPER_COLORS, () => draft.wheelPaint.caliper, edit((color) => (draft.wheelPaint.caliper = color)), () => FACTORY_WHEEL_COLORS.caliper),
      {
        el: item('Factory wheels', () => {
          const { parts, wheelPaint } = defaultVehicleConfig(draft.model);
          for (const slot of WHEEL_SLOTS) (draft.parts as Record<PartSlot, string>)[slot] = parts[slot];
          draft.wheelPaint = wheelPaint;
          apply();
          controls.forEach((c) => c.refresh());
        }),
        refresh() {},
      },
    ];
  }

  function upgradesPage(): Control[] {
    return view.garage.upgrades.map((track) => {
      let shown = track.options.find((o) => o.fitted) ?? track.options[0]!;
      const show = () => {
        showStats(shown.fitted ? null : shown);
        if (shown.price !== null) offer(shown.price, shown.label, () => actions.fitUpgrade?.(track.id, shown.id) ?? false, control.el);
        else offer(null, '', null);
      };
      const control = choice(track.label, track.options.map((o) => [o.id, o.label] as const), () => shown.id, (id) => {
        shown = track.options.find((o) => o.id === id)!;
        // What is paid for goes straight on the car.
        if (shown.price === null && !shown.fitted && actions.fitUpgrade?.(track.id, id)) {
          build();
          return;
        }
        show();
      }, track.summary, () => shown.price !== null && buyNow(),
        () => (shown.price !== null ? `${thousands(shown.price)} cr` : shown.fitted ? 'Fitted' : 'Owned'));
      control.el.addEventListener('focus', show);
      return control;
    });
  }

  function tuningPage(): void {
    const groups = view.garage.tuning ?? [];
    if (groups.length === 0 || !actions.tune) return;
    let at = groups[0]!.id;
    const help = h('p', { class: 'help' });
    const holder = h('div', { class: 'page' });
    const fill = () => {
      const group = (view.garage.tuning ?? []).find((g) => g.id === at)!;
      help.textContent = group.help;
      const reset = item('Reset to stock', () => {
        actions.resetTuning?.(at);
        fill();
        measureSoon();
      });
      holder.replaceChildren(...group.items.map((i) => tuningLine(i, measureSoon)), ...(actions.resetTuning ? [reset] : []));
    };
    const pick = choice('Setting', groups.map((g) => [g.id, g.label] as const), () => at, (id) => {
      at = id;
      fill();
    });
    fill();
    controls.push(pick);
    tabs.add('Tuning', h('div', { class: 'page' }, pick.el, help, holder));
  }

  function tuningLine(t: TuningItem, changed: () => void): HTMLElement {
    const digits = Math.max(0, Math.ceil(-Math.log10(t.step)));
    const live = () => (view.garage.tuning ?? []).flatMap((g) => g.items).find((i) => i.id === t.id) ?? t;
    if (t.locked !== null) return h('div', { class: 'line locked' }, h('span', { class: 'name' }, t.label), h('span', {}, t.locked));
    return stepper(t.label, t, () => live().value, (v) => {
      actions.tune!(t.id, v);
      changed();
    }, (v) => `${v.toFixed(digits)}${t.unit ? ` ${t.unit}` : ''}`, t.ends).el;
  }

  function build(): void {
    clearTimeout(settled);
    const before = tabs.names.length > 0 ? tabs.current : '';
    const focused = tabs.focusedIndex();
    draft = structuredClone(view.garage.config);
    controls = [];
    tabs = new Tabs((name) => {
      offer(null, '', null);
      // Looks do not change what the car can do, and the car should be easy to see.
      const looks = !['Cars', 'Upgrades', 'Tuning'].includes(name);
      el.toggleAttribute('data-bare', looks);
      stats.el.hidden = looks || (view.garage.rating == null && !view.garage.stats?.length);
      show(PAGE_VIEWS[name] ?? null);
      showStats();
      if (previewing) vehicles.applyConfig(draft);
      previewing = null;
      if (!unpaid()) return;
      if (name === 'Wheels' || name === 'Body') apply();
      else {
        // Elsewhere nothing sells it, and Enter does something else: what is not paid for comes off.
        draft = paid();
        vehicles.applyConfig(draft);
        controls.forEach((c) => c.refresh());
      }
    });
    page('Cars', carPage());
    page('Paint', paintPage());
    page('Livery', liveryPage());
    page('Wheels', wheelsPage());
    page('Body', bodyPage());
    page('Lights', lightsPage());
    page('Interior', interiorPage());
    page('Upgrades', upgradesPage());
    tuningPage();
    showCredits();
    header.replaceChildren(heading('Garage'), tabs.bar);
    body.replaceChildren(tabs.body);
    vehicles.applyConfig(draft);
    showStats();
    if (tabs.names.length > 0) tabs.show(Math.max(0, tabs.names.indexOf(before)));
    tabs.focusAt(focused);
  }

  /** Moves the car out from behind the panel: right in landscape, up in portrait. */
  const frame = () => {
    const { innerWidth: w, innerHeight: tall } = window;
    const panel = body.offsetLeft + body.offsetWidth;
    // Higher still while the figures stand below it.
    const figures = stats.el.hidden ? 0 : 1;
    if (w > tall) camera.setViewOffset(w, tall, -panel / 2, tall * (0.09 + 0.09 * figures), w, tall);
    else camera.setViewOffset(w, tall, 0, tall * (0.23 + 0.03 * figures), w, tall);
    if (shot?.seat) {
      vehicles.garage?.sit(head.yaw, head.pitch);
      return;
    }
    // The room beside the panel, less a margin, at the lens the showroom uses.
    const room = Math.tan((17 * Math.PI) / 180) * ((w - panel) / tall - 0.06);
    const near = shot?.zoom ?? 1;
    vehicles.garage?.orbit(yaw, pitch, near * zoom * (w > tall ? Math.max(8.2, reach(previewing ?? draft.model, yaw, room)) : 10.2));
  };

  const el = h('section', { class: 'screen garage', 'aria-label': 'Garage' }, header, body, aside);
  el.addEventListener('pointerdown', (e) => {
    if (e.target !== el && e.target !== body) return;
    el.setPointerCapture(e.pointerId);
  });
  el.addEventListener('pointermove', (e) => {
    if (!el.hasPointerCapture(e.pointerId)) return;
    hold(performance.now());
    if (shot?.seat) {
      turnHead(e.movementX * 0.004, -e.movementY * 0.003);
      return;
    }
    yaw -= e.movementX * 0.006;
    pitch = Math.min(0.8, Math.max(0.02, pitch + e.movementY * 0.004));
  });
  el.addEventListener('wheel', (e) => {
    if (e.target !== el && e.target !== body) return;
    zoom = Math.min(1.16, Math.max(0.55, zoom + Math.sign(e.deltaY) * 0.05));
  }, { passive: true });

  return {
    el,
    open() {
      vehicles.garage?.enter();
      build();
    },
    focus: () => (current && !current.closest('[hidden]') ? current.focus() : tabs.focus()),
    close() {
      clearTimeout(settled);
      camera.clearViewOffset();
      shot = null;
      turning = false;
      vehicles.garage?.exit();
      vehicles.applyConfig(view.garage.config);
    },
    tab: (step) => tabs.step(step),
    deviceChanged: writeOffer,
    update(now, seconds, stick) {
      if (shot?.seat) {
        if (Math.abs(stick.x) > 0.15) turnHead(-stick.x * seconds * 1.6, 0);
        if (Math.abs(stick.y) > 0.15) turnHead(0, stick.y * seconds);
      } else if (Math.abs(stick.x) > 0.15 || Math.abs(stick.y) > 0.15) {
        hold(now);
        yaw += stick.x * seconds * 2.2;
        pitch = Math.min(0.8, Math.max(0.02, pitch + stick.y * seconds));
      } else if (turning && shot) {
        const share = calm() ? 1 : Math.min(1, seconds * 5);
        // The short way round.
        const left = Math.atan2(Math.sin(shot.yaw - yaw), Math.cos(shot.yaw - yaw));
        yaw += left * share;
        pitch += (shot.pitch - pitch) * share;
        turning = Math.abs(left) > 0.01 || Math.abs(shot.pitch - pitch) > 0.01;
      } else if (now > heldUntil && !shot && !calm()) yaw += seconds * 0.12;
      frame();
    },
  };
}
