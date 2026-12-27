import type { PerspectiveCamera } from 'three';
import type { VehiclesModule } from '../core/types';
import type { CarStat, SHIPPED, TuningItem, UpgradeOption } from '../core/ui';
import {
  defaultVehicleConfig, LIVERIES, PAINT_FINISHES, PART_CATALOG, PART_SLOTS,
  type HexColor, type PaintZone, type PartSlot, type VehicleConfig,
} from '../core/vehicleConfig';
import { choice, slider, stepper, Tabs, type Control } from './controls';
import { h, Ticks } from './dom';
import { ratingText, speedUnit, speedValue, thousands, type Units } from './format';
import { heading, item, type MenuHost, type Screen } from './screens';

const ZONES: readonly (readonly [PaintZone, string])[] = [['primary', 'Body'], ['secondary', 'Panels'], ['accent', 'Stripes'], ['trim', 'Trim']];

/** Chosen to look right under the street lamps: nothing fluorescent. */
const COLORS: readonly (readonly [HexColor, string])[] = [
  ['#e6ad0c', 'Works yellow'], ['#d9761a', 'Rust orange'], ['#c23a1e', 'Signal red'], ['#7d1a1f', 'Wine red'], ['#8a4a5e', 'Old rose'], ['#4d3a63', 'Plum'],
  ['#24407a', 'Harbour blue'], ['#2f7fa3', 'Rain blue'], ['#1f6f68', 'Petrol'], ['#2c5b34', 'Racing green'], ['#7c8a3c', 'Moss'], ['#b39b6b', 'Sand'],
  ['#e9e4d8', 'Bone white'], ['#b8bdbf', 'Silver'], ['#7f878b', 'Steel'], ['#454b4f', 'Graphite'], ['#1c2023', 'Asphalt'], ['#0b0c0e', 'Black'],
];
const LAMPS: readonly (readonly [HexColor, string])[] = [
  ['#ff2a10', 'Red'], ['#ff5a1e', 'Orange'], ['#ffb03a', 'Amber'], ['#ff3b6b', 'Pink'], ['#ffffff', 'White'],
];

/** Whether black reads better than white on a colour. */
const light = (color: string): boolean => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
  return r! * 0.299 + g! * 0.587 + b! * 0.114 > 140;
};

const word = (id: string): string => id.charAt(0).toUpperCase() + id.slice(1);
const slotName = (slot: string): string => word(slot.replace(/([A-Z])/g, (c) => ` ${c.toLowerCase()}`));

/** A row of colours, the last one for any other colour. */
function swatches(label: string, colors: readonly (readonly [HexColor, string])[], get: () => HexColor, set: (color: HexColor) => void, factory: () => HexColor): Control {
  const el = h('div', { class: 'swatches', role: 'group', 'aria-label': label });
  const chosen = h('output');
  const buttons = colors.map(([color, name]) => {
    const button = h('button', { type: 'button', class: 'swatch', style: `--color:${color};--mark:${light(color) ? '#08090b' : '#fff'}`, 'aria-label': name });
    button.addEventListener('click', () => {
      set(color);
      refresh();
    });
    return button;
  });
  const other = h('input', { type: 'color', class: 'swatch', 'aria-label': 'Another colour' });
  other.addEventListener('input', () => {
    set(other.value as HexColor);
    refresh();
  });
  el.append(...buttons, other);
  const refresh = () => {
    const now = get();
    buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(colors[i]![0] === now)));
    chosen.textContent = colors.find(([color]) => color === now)?.[1] ?? (now === factory() ? 'Factory colour' : 'Own colour');
    other.value = now;
  };
  refresh();
  return { el: h('div', { class: 'color-row' }, h('div', { class: 'color-name' }, h('span', { class: 'name' }, label), chosen), el), refresh };
}

const COUNT = 24;

/** Old value, arrow, new value. */
const step = (from: string, to: string, better: boolean) => [h('i', {}, `${from} → `), h('b', { class: better ? 'better' : 'worse' }, to)];

/** The car's figures, and what a kit would change about them. */
class Stats {
  readonly el = h('div', { class: 'stats' });

  constructor(private readonly units: () => Units) {}

  show(rating: number | null, stats: readonly CarStat[], next: UpgradeOption | null): void {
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
    this.el.replaceChildren(...title, ...rows);
  }
}

export function garageScreen(host: MenuHost, vehicles: VehiclesModule, camera: PerspectiveCamera, shipped: typeof SHIPPED, calm: () => boolean): Screen {
  const { view, actions } = host;
  const stats = new Stats(() => host.preferences.units);
  const credits = h('p', { class: 'credits' });
  const buy = h('button', { type: 'button', class: 'item buy' });
  const header = h('header', {});
  const aside = h('aside', { class: 'garage-side' }, credits, stats.el, buy);
  const body = h('div', { class: 'garage-body' });
  let tabs = new Tabs();
  let controls: Control[] = [];
  let draft: VehicleConfig = structuredClone(view.garage.config);
  let purchase: (() => boolean) | null = null;
  /** The car on screen is only being looked at. */
  let previewing = false;
  let settled = 0;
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
  let distance = 8.2;
  let heldUntil = 0;
  const hold = (now: number) => (heldUntil = now + 6000);

  const offer = (price: number | null, name: string, run: (() => boolean) | null) => {
    purchase = run;
    buy.hidden = run === null;
    host.refreshHints();
    if (run === null) return;
    const short = price !== null && view.garage.credits !== null && price > view.garage.credits;
    const missing = short ? price - view.garage.credits! : 0;
    buy.replaceChildren(
      h('span', {}, ...(short ? [`Need ${thousands(missing)} cr more`] : [h('kbd', {}, host.selectKey), ` Buy ${name}`])),
      h('span', {}, `${thousands(price ?? 0)} cr`),
    );
    buy.toggleAttribute('disabled', short);
  };
  const showStats = (next: UpgradeOption | null = null) =>
    stats.show(view.garage.rating ?? null, view.garage.stats ?? [], next);

  /** Measuring the car takes a moment, so it waits until the slider rests. */
  const measureSoon = () => {
    clearTimeout(settled);
    settled = window.setTimeout(showStats, 250);
  };

  /** The first part on the car that is not paid for. */
  const unpaid = () => view.garage.parts.find((p) => p.price !== null && draft.parts[p.slot] === p.id);
  const partName = (slot: PartSlot, id: string) => PART_CATALOG[slot].find((o) => o.id === id)?.label ?? id;
  const apply = () => {
    vehicles.applyConfig(draft);
    const open = unpaid();
    if (!open) {
      actions.saveConfig(draft);
      offer(null, '', null);
      return;
    }
    offer(open.price, partName(open.slot, open.id), () => {
      const bought = actions.buyPart(open.slot, open.id);
      if (bought) actions.saveConfig(draft);
      return bought;
    });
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
    return cars.map((car) => {
      const el = item(car.name, () => {
        if (car.price === null) actions.selectCar?.(car.model);
        else if (!actions.buyCar(car.model)) return;
        build();
      }, car.summary);
      const missing = car.price === null || view.garage.credits === null ? 0 : car.price - view.garage.credits;
      const cost = car.price === null ? 'yours' : `${thousands(car.price)} cr${missing > 0 ? `, ${thousands(missing)} more than you have` : ''}`;
      el.append(h('small', {}, [car.rating == null ? '' : ratingText(car.rating), cost].filter(Boolean).join(', ')));
      if (missing > 0) el.setAttribute('aria-disabled', 'true');
      el.setAttribute('data-enter', car.price === null ? 'Select' : missing > 0 ? '' : 'Buy');
      el.addEventListener('focus', () => {
        previewing = car.model !== draft.model;
        vehicles.applyConfig(previewing ? defaultVehicleConfig(car.model) : draft);
        stats.show(car.rating ?? null, car.stats, null);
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
      swatches('Tail lamps', LAMPS, () => draft.lights, edit((v) => (draft.lights = v)), () => defaultVehicleConfig(draft.model).lights),
      ...(shipped.wear ? [slider('Wear', () => draft.wear, edit((v) => (draft.wear = v)), { note: 'For looks only.' })] : []),
      {
        el: item('Reset to factory paint', () => {
          const { paint, lights, glass, wear } = defaultVehicleConfig(draft.model);
          Object.assign(draft, { paint, lights, glass, wear });
          apply();
          controls.forEach((c) => c.refresh());
        }),
        refresh() {},
      },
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

  function partsPage(): Control[] {
    if (!shipped.parts) return [];
    return PART_SLOTS.map((slot) =>
      choice(slotName(slot), PART_CATALOG[slot].map((o) => {
        return [o.id as string, o.label] as const;
      }), () => draft.parts[slot], edit((id) => ((draft.parts as Record<PartSlot, string>)[slot] = id)), '', () => unpaid()?.slot === slot && buyNow(), () => {
        const price = view.garage.parts.find((p) => p.slot === slot && p.id === draft.parts[slot])?.price ?? null;
        return price === null ? '' : `${thousands(price)} cr`;
      }),
    );
  }

  function upgradesPage(): Control[] {
    return view.garage.upgrades.map((track) => {
      let shown = track.options.find((o) => o.fitted) ?? track.options[0]!;
      const show = () => {
        showStats(shown.fitted ? null : shown);
        if (shown.price !== null) offer(shown.price, shown.label, () => actions.fitUpgrade?.(track.id, shown.id) ?? false);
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
      // Colours do not change what the car can do, and the car should be easy to see.
      el.toggleAttribute('data-bare', name === 'Paint' || name === 'Livery');
      stats.el.hidden = name === 'Paint' || name === 'Livery' || (view.garage.rating == null && !view.garage.stats?.length);
      frame();
      showStats();
      if (previewing) vehicles.applyConfig(draft);
      previewing = false;
      if (unpaid()) apply();
    });
    page('Cars', carPage());
    page('Paint', paintPage());
    page('Livery', liveryPage());
    page('Parts', partsPage());
    page('Upgrades', upgradesPage());
    tuningPage();
    const money = view.garage.credits;
    credits.textContent = money === null ? '' : `${thousands(money)} cr`;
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
    // Higher still while the figures stand below it.
    const figures = stats.el.hidden ? 0 : 1;
    if (w > tall) camera.setViewOffset(w, tall, -w * 0.19, tall * (0.09 + 0.09 * figures), w, tall);
    else camera.setViewOffset(w, tall, 0, tall * (0.23 + 0.03 * figures), w, tall);
  };

  const el = h('section', { class: 'screen garage', 'aria-label': 'Garage' }, header, body, aside);
  el.addEventListener('pointerdown', (e) => {
    if (e.target !== el && e.target !== body) return;
    el.setPointerCapture(e.pointerId);
  });
  el.addEventListener('pointermove', (e) => {
    if (!el.hasPointerCapture(e.pointerId)) return;
    hold(performance.now());
    yaw -= e.movementX * 0.006;
    pitch = Math.min(0.8, Math.max(0.02, pitch + e.movementY * 0.004));
  });
  el.addEventListener('wheel', (e) => {
    if (e.target !== el && e.target !== body) return;
    distance = Math.min(9.5, Math.max(4.5, distance + Math.sign(e.deltaY) * 0.4));
  }, { passive: true });

  return {
    el,
    open() {
      vehicles.garage?.enter();
      frame();
      window.addEventListener('resize', frame);
      build();
    },
    focus: () => tabs.focus(),
    close() {
      clearTimeout(settled);
      window.removeEventListener('resize', frame);
      camera.clearViewOffset();
      vehicles.garage?.exit();
      vehicles.applyConfig(view.garage.config);
    },
    tab: (step) => tabs.step(step),
    update(now, seconds, stick) {
      if (Math.abs(stick.x) > 0.15 || Math.abs(stick.y) > 0.15) {
        hold(now);
        yaw += stick.x * seconds * 2.2;
        pitch = Math.min(0.8, Math.max(0.02, pitch + stick.y * seconds));
      } else if (now > heldUntil && !calm()) yaw += seconds * 0.12;
      vehicles.garage?.orbit(yaw, pitch, window.innerWidth > window.innerHeight ? distance : distance * 1.24);
    },
  };
}
