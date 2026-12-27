import type { MapOffer } from '../core/maps';
import type { TimeOfDay, Weather } from '../core/settings';
import type { RaceSetup, SHIPPED, TrackInfo } from '../core/ui';
import { assistControls } from './assists';
import { choice, Tabs, type Control } from './controls';
import { h } from './dom';
import { figure, longDistance, ratingText, thousands } from './format';
import { currentTrackId, mapsOf, offersOn, routesOf, type Offer, type Plan } from './routes';
import { heading, item, type MenuHost, type Screen } from './screens';
import { TrackMap } from './trackMap';

const WEATHER_NAMES: Readonly<Record<Weather, string>> = { clear: 'Clear', drizzle: 'Drizzle', rain: 'Rain', storm: 'Storm' };
const TIME_NAMES: Readonly<Record<TimeOfDay, string>> = { dusk: 'Dusk', night: 'Night', dawn: 'Dawn', day: 'Day' };

const facts = (rows: readonly (readonly [string, string])[]) =>
  h('dl', { class: 'facts' }, ...rows.map(([name, value]) => h('div', {}, h('dt', {}, name), h('dd', {}, value))));

/** Starts what has been chosen, going to its route first when that is not the one on screen. */
export type Go = (setup: RaceSetup, track: TrackInfo, map: MapOffer) => void;

/** The first question of a race, leaving out every question with a single answer. */
export function firstQuestion(host: MenuHost, plan: Plan): 'maps' | 'events' | null {
  const maps = mapsOf(host.view);
  if (maps.length > 1) return 'maps';
  plan.map = maps[0] ?? null;
  if (!plan.map) return null;
  const routes = routesOf(plan.map, host.view);
  return routes.length > 1 || (host.view.events?.length ?? 0) > 0 ? 'events' : null;
}

/** The maps, and beside them the routes of the highlighted one. */
export function mapsScreen(host: MenuHost, plan: Plan): Screen {
  const list = h('nav', { class: 'list events' });
  const detail = h('aside', { class: 'detail routes', 'aria-live': 'polite' });
  const lines = new Map<MapOffer, HTMLElement>();

  const describe = (map: MapOffer) => {
    const { units } = host.preferences;
    detail.replaceChildren(
      ...routesOf(map, host.view).map((track) => {
        const outline = new TrackMap(true);
        outline.show(track);
        return h('figure', {}, outline.el, h('figcaption', {}, h('b', {}, track.name), longDistance(track.metres, units)));
      }),
    );
  };

  return {
    el: h('section', { class: 'screen wide', 'aria-label': 'Choose a map' }, h('header', {}, heading('Choose a map')),
      h('div', { class: 'split-view' }, h('div', { class: 'pages' }, list), detail)),
    open() {
      lines.clear();
      for (const map of mapsOf(host.view)) {
        const line = item(map.name, () => {
          plan.map = map;
          host.show('events');
        }, map.summary);
        line.addEventListener('focus', () => describe(map));
        lines.set(map, line);
      }
      list.replaceChildren(...lines.values());
    },
    focus: () => {
      const here = [...lines.keys()].find((map) => map.routes.some(([id]) => id === currentTrackId()));
      const line = lines.get((plan.map ?? here)!) ?? [...lines.values()][0];
      line?.focus();
    },
  };
}

/** Routes as tabs, what can be done on each below, and the highlighted line in detail beside it. */
export function eventsScreen(host: MenuHost, plan: Plan): Screen {
  const { view } = host;
  const outline = new TrackMap(true);
  const detail = h('aside', { class: 'detail', 'aria-live': 'polite' });
  const body = h('div', { class: 'split-view' });
  let tabs = new Tabs();
  const header = h('header', {});

  const describe = ({ event, mode, track }: Offer) => {
    const { units } = host.preferences;
    const best = event ? event.best : (mode?.best ?? null);
    outline.show(track);
    detail.replaceChildren(
      outline.el, h('h3', {}, track.name), h('p', {}, track.summary),
      facts([
        ['Length', longDistance(track.metres, units)],
        ...(track.corners ? [['Corners', String(track.corners)] as const] : []),
        ...(event?.laps != null ? [['Laps', String(event.laps)] as const] : []),
        ...(event && event.opponents > 0 ? [['Opponents', String(event.opponents)] as const] : []),
        ...(event?.ratingLimit != null ? [['Cars up to', ratingText(event.ratingLimit)] as const] : []),
        ...(event?.reward != null ? [['First prize', `${thousands(event.reward)} cr`] as const] : []),
        ...(best ? [[best.label, figure(best, units)] as const] : []),
      ]),
    );
  };

  const line = (offer: Offer) => {
    const { event, mode } = offer;
    const locked = event?.locked ?? null;
    const el = item(event?.name ?? mode?.name ?? '', () => {
      if (locked !== null) return;
      plan.offer = offer;
      host.show('setup');
    }, locked ?? event?.summary ?? mode?.summary ?? '');
    if (locked !== null) el.setAttribute('aria-disabled', 'true');
    el.addEventListener('focus', () => describe(offer));
    return el;
  };

  return {
    el: h('section', { class: 'screen wide', 'aria-label': 'Choose a route' }, header, body),
    open() {
      tabs = new Tabs();
      const routes = plan.map ? routesOf(plan.map, view) : [];
      for (const track of routes) tabs.add(track.name, h('nav', { class: 'list events' }, ...offersOn(track, view).map(line)));
      header.replaceChildren(heading(plan.map?.name ?? ''), tabs.bar);
      body.replaceChildren(tabs.body, detail);
      if (routes.length > 0) tabs.show(Math.max(0, routes.findIndex((t) => t.id === (plan.offer?.track.id ?? currentTrackId()))));
    },
    focus: () => tabs.focus(),
    tab: (step) => tabs.step(step),
  };
}

/** Conditions, car, opponents and driving aids for what was chosen. */
export function setupScreen(host: MenuHost, plan: Plan, shipped: typeof SHIPPED, begin: Go): Screen {
  const { view, actions } = host;
  const title = heading('');
  const where = h('p', { class: 'where' });
  const page = h('div', { class: 'page' });
  const note = h('p', { class: 'note' });

  const setup = (offer: Offer): RaceSetup => ({
    eventId: offer.event?.id ?? null,
    modeId: offer.event?.modeId ?? offer.mode!.id,
    trackId: offer.track.id,
    difficultyId: plan.difficultyId,
    weather: plan.weather,
    timeOfDay: plan.timeOfDay,
  });
  const go = item('Start', () => {
    if (plan.offer && plan.map) begin(setup(plan.offer), plan.offer.track, plan.map);
  });
  const list = h('nav', { class: 'list' }, go);
  const sum = () => {
    const limit = plan.offer?.event?.ratingLimit ?? null;
    const rating = view.garage.rating ?? null;
    const tooFast = limit !== null && rating !== null && rating > limit;
    const bonus = plan.offer ? (actions.bonus?.(setup(plan.offer)) ?? null) : null;
    note.textContent = tooFast
      ? `This event is for cars up to ${ratingText(limit)}. Yours is ${ratingText(rating)}.`
      : bonus !== null && bonus > 0
        ? plan.offer?.event?.reward != null
          ? `First prize ${thousands(plan.offer.event.reward * (1 + bonus))} cr (+${Math.round(bonus * 100)} %)`
          : `These settings pay ${Math.round(bonus * 100)} % extra`
        : '';
    note.toggleAttribute('data-bad', tooFast);
    note.toggleAttribute('data-pay', !tooFast);
    go.toggleAttribute('disabled', tooFast);
  };

  /** Keeps the last choice if this map offers it. */
  const conditions = (): Control[] => {
    const { weathers = [], times = [] } = plan.map ?? {};
    const keep = <T>(value: T | null, options: readonly T[]) => (value !== null && options.includes(value) ? value : (options[0] ?? null));
    plan.weather = keep(plan.weather, weathers);
    plan.timeOfDay = keep(plan.timeOfDay, times);
    return [
      ...(weathers.length > 1 ? [choice('Weather', weathers.map((w) => [w, WEATHER_NAMES[w]] as const), () => plan.weather!, (w) => (plan.weather = w))] : []),
      ...(times.length > 1 ? [choice('Time of day', times.map((t) => [t, TIME_NAMES[t]] as const), () => plan.timeOfDay!, (t) => (plan.timeOfDay = t))] : []),
    ];
  };

  return {
    el: h('section', { class: 'screen wide', 'aria-label': 'Before the start' }, h('header', {}, title, where), page, h('div', {}, note, list)),
    open() {
      const { garage } = view;
      const { offer, map } = plan;
      const raced = (offer?.event?.opponents ?? 0) > 0;
      const difficulties = raced ? (view.difficulties ?? []) : [];
      title.textContent = offer?.event?.name ?? offer?.mode?.name ?? '';
      go.firstElementChild!.textContent = raced ? 'To the grid' : 'Start';
      plan.difficultyId = difficulties.find((d) => d.id === plan.difficultyId)?.id ?? difficulties[0]?.id ?? null;
      const car = garage.cars.find((c) => c.model === garage.config.model);
      const cars = garage.cars.filter((c) => c.price === null);
      // A car that cannot be changed here is part of the heading, not of the choices.
      const only = cars.length <= 1 && car ? (garage.rating == null ? car.name : `${car.name}, ${ratingText(garage.rating)}`) : '';
      where.textContent = [`${map?.name ?? ''}, ${offer?.track.name ?? ''}`, only].filter(Boolean).join('. ');
      const controls = [
        ...conditions(),
        ...(cars.length > 1 && actions.selectCar
          ? [choice('Car', cars.map((c) => [c.model, c.rating == null ? c.name : `${c.name}, ${ratingText(c.rating)}`] as const), () => garage.config.model, (model) => {
              actions.selectCar!(model);
              sum();
            })]
          : []),
        ...(difficulties.length > 0
          ? [choice('Opponents', difficulties.map((d) => [d.id, d.name] as const), () => plan.difficultyId ?? '', (id) => {
              plan.difficultyId = id;
              sum();
            })]
          : []),
        ...assistControls(host, shipped, sum),
      ];
      page.replaceChildren(...controls.map((c) => c.el));
      sum();
    },
    // Most races are started without changing anything.
    focus: () => (go.hasAttribute('disabled') ? page.querySelector<HTMLElement>('[tabindex="0"]') : go)?.focus(),
  };
}

/** The field, waiting for the start. */
export function gridScreen(host: MenuHost): Screen {
  const title = heading('');
  const field = h('ol', { class: 'grid-field' });
  const list = h('nav', { class: 'list' }, item('Start', () => host.actions.launch?.()), item('Leave the race', () => host.actions.quit()));
  return {
    el: h('section', { class: 'screen', 'aria-label': 'Starting grid' }, h('div', {}, title, field), list),
    open() {
      const grid = host.view.session?.grid;
      if (!grid) return;
      title.textContent = grid.event.name;
      field.replaceChildren(
        ...grid.entrants.map((e) =>
          h('li', e.player ? { class: 'you' } : {}, h('b', {}, String(e.place)), h('span', {}, e.name), h('small', {}, e.rating === null ? e.car : `${e.car}, ${ratingText(e.rating)}`)),
        ),
      );
    },
  };
}
