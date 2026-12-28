import type { Condition, MapOffer } from '../core/maps';
import type { VehiclesModule } from '../core/types';
import type { RaceSetup, SHIPPED, TrackInfo } from '../core/ui';
import { assistControls } from './assists';
import { choice, Tabs, type Control } from './controls';
import { h } from './dom';
import { figure, longDistance, ratingText, thousands } from './format';
import { currentCondition, currentMap, currentTime, currentTrackId, mapsOf, type Offer, offersOn, pick, type Plan, routesOf } from './routes';
import { heading, item, type MenuHost, type Screen } from './screens';
import { TrackMap } from './trackMap';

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
        ...(event?.reward != null ? [[event.opponents > 0 ? 'First prize' : 'Prize', `${thousands(event.reward)} cr`] as const] : []),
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
      const routes = plan.map ? routesOf(plan.map, view) : [];
      // A tab that was clicked keeps the focus, and no line below it has said yet what this route is.
      tabs = new Tabs((name) => {
        const route = routes.find((t) => t.name === name);
        const first = route && offersOn(route, view)[0];
        if (first) describe(first);
      });
      for (const track of routes) tabs.add(track.name, h('nav', { class: 'list events' }, ...offersOn(track, view).map(line)));
      header.replaceChildren(heading(plan.map?.name ?? ''), tabs.bar);
      body.replaceChildren(tabs.body, detail);
      if (routes.length > 0) tabs.show(Math.max(0, routes.findIndex((t) => t.id === (plan.offer?.track.id ?? currentTrackId()))));
    },
    focus: () => tabs.focus(),
    tab: (step) => tabs.step(step),
  };
}

const raced = (offer: Offer | null) => (offer?.event?.opponents ?? 0) > 0;

/** Conditions, car, opponents and driving aids for what was chosen. */
export function setupScreen(host: MenuHost, vehicles: VehiclesModule, plan: Plan, shipped: typeof SHIPPED, begin: Go): Screen {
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
    condition: plan.condition,
    time: plan.time,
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
          ? `${raced(plan.offer) ? 'First prize' : 'Prize'} ${thousands(plan.offer.event.reward * (1 + bonus))} cr (+${Math.round(bonus * 100)} %)`
          : `These settings pay ${Math.round(bonus * 100)} % extra`
        : '';
    note.toggleAttribute('data-bad', tooFast);
    note.toggleAttribute('data-pay', !tooFast);
    go.toggleAttribute('disabled', tooFast);
  };

  /** Keeps the last choice if this map offers it. With a single condition there is nothing to choose. */
  const conditions = (): Control[] => {
    const { conditions: skies = [], times = [] } = plan.map ?? {};
    const here = plan.map === currentMap();
    plan.condition = pick(skies, plan.condition, here ? currentCondition() : null);
    plan.time = pick(times, plan.time, here ? currentTime() : null);
    const names = (offers: readonly Condition[]) => offers.map((c) => [c.id, c.name] as const);
    return [
      ...(skies.length > 1 ? [choice(times.length > 0 ? 'Weather' : 'Weather and light', names(skies), () => plan.condition!, (id) => (plan.condition = id))] : []),
      ...(times.length > 1 ? [choice('Time of day', names(times), () => plan.time!, (id) => (plan.time = id))] : []),
    ];
  };

  return {
    el: h('section', { class: 'screen wide', 'aria-label': 'Before the start' }, h('header', {}, title, where), page, h('div', {}, note, list)),
    open() {
      const { garage } = view;
      const { offer, map } = plan;
      const difficulties = raced(offer) ? (view.difficulties ?? []) : [];
      title.textContent = offer?.event?.name ?? offer?.mode?.name ?? '';
      go.firstElementChild!.textContent = raced(offer) ? 'To the grid' : 'Start';
      plan.difficultyId = difficulties.find((d) => d.id === plan.difficultyId)?.id ?? difficulties.find((d) => d.standard)?.id ?? difficulties[0]?.id ?? null;
      const car = garage.cars.find((c) => c.model === garage.config.model);
      const cars = garage.cars.filter((c) => c.price === null);
      // A car that cannot be changed here is part of the heading, not of the choices.
      const only = cars.length <= 1 && car ? (garage.rating == null ? car.name : `${car.name}, ${ratingText(garage.rating)}`) : '';
      where.textContent = [`${map?.name ?? ''}, ${offer?.track.name ?? ''}`, only].filter(Boolean).join('. ');
      const controls: Control[] = [
        ...conditions(),
        ...(cars.length > 1 && actions.selectCar
          ? [choice('Car', cars.map((c) => [c.model, c.rating == null ? c.name : `${c.name}, ${ratingText(c.rating)}`] as const), () => garage.config.model, (model) => {
              actions.selectCar!(model);
              vehicles.applyConfig(view.garage.config);
              sum();
            })]
          : []),
        ...(difficulties.length > 0
          ? [choice('Opponents', difficulties.map((d) => [d.id, d.name] as const), () => plan.difficultyId ?? '', (id) => {
              plan.difficultyId = id;
              controls.forEach((c) => c.refresh());
              sum();
            }, 'How hard they drive.', undefined, () => difficulties.find((d) => d.id === plan.difficultyId)?.summary ?? '')]
          : []),
        ...assistControls(host, shipped, sum, () => difficulties.find((d) => d.id === plan.difficultyId)?.rewinds),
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
  const note = h('p', { class: 'note' });
  const field = h('ol', { class: 'grid-field' });
  const list = h('nav', { class: 'list' }, item('Start', () => host.actions.launch?.()), item('Leave the race', () => host.actions.quit()));
  return {
    el: h('section', { class: 'screen', 'aria-label': 'Starting grid' }, h('div', {}, title, note, field), list),
    open() {
      const grid = host.view.session?.grid;
      if (!grid) return;
      title.textContent = grid.event.name;
      note.textContent = grid.note ?? '';
      field.replaceChildren(
        ...grid.entrants.map((e) =>
          h('li', e.player ? { class: 'you' } : {}, h('b', {}, String(e.place)), h('span', {}, e.name), h('small', {}, e.rating === null ? e.car : `${e.car}, ${ratingText(e.rating)}`)),
        ),
      );
    },
  };
}
