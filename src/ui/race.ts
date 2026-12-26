import { type EventInfo, type RaceSetup, type SHIPPED, type TrackInfo } from '../core/ui';
import { assistControls } from './assists';
import { choice, Tabs, type Control } from './controls';
import { h } from './dom';
import { figure, longDistance, ratingText, thousands } from './format';
import { heading, item, type MenuHost, type Screen } from './screens';
import { TrackMap } from './trackMap';

const facts = (rows: readonly (readonly [string, string])[]) =>
  h('dl', { class: 'facts' }, ...rows.map(([name, value]) => h('div', {}, h('dt', {}, name), h('dd', {}, value))));

/** What the player is putting together between the event list and the grid. */
export interface Plan {
  event: EventInfo | null;
  difficultyId: string | null;
}

/** Tracks as tabs, their events below, and the highlighted event beside them. */
export function eventsScreen(host: MenuHost, plan: Plan): Screen {
  const { view } = host;
  const map = new TrackMap();
  const detail = h('aside', { class: 'detail', 'aria-live': 'polite' });
  const body = h('div', { class: 'split-view' });
  let tabs = new Tabs();
  const header = h('header', {});

  const describe = (event: EventInfo, track: TrackInfo | undefined) => {
    const { units } = host.preferences;
    if (track) {
      map.show(track);
      map.mark([]);
    }
    detail.replaceChildren(
      ...(track ? [map.el, h('h3', {}, track.name), h('p', {}, track.summary)] : []),
      facts([
        ...(track ? [['Length', longDistance(track.metres, units)] as const] : []),
        ...(event.laps === null ? [] : [['Laps', String(event.laps)] as const]),
        ...(event.opponents > 0 ? [['Opponents', String(event.opponents)] as const] : []),
        ...(event.ratingLimit === null ? [] : [['Cars up to', ratingText(event.ratingLimit)] as const]),
        ...(event.reward === null ? [] : [['First prize', `${thousands(event.reward)} cr`] as const]),
        ...(event.best ? [[event.best.label, figure(event.best, units)] as const] : []),
      ]),
    );
  };

  const line = (event: EventInfo, track: TrackInfo | undefined) => {
    const el = item(event.name, () => {
      if (event.locked !== null) return;
      plan.event = event;
      host.show('setup');
    }, event.locked ?? event.summary);
    if (event.locked !== null) el.setAttribute('aria-disabled', 'true');
    el.addEventListener('focus', () => describe(event, track));
    return el;
  };

  return {
    el: h('section', { class: 'screen wide', 'aria-label': 'Choose an event' }, header, body),
    open() {
      const events = view.events ?? [];
      const tracks = (view.tracks ?? []).filter((t) => events.some((e) => e.trackId === t.id));
      tabs = new Tabs();
      for (const track of tracks) {
        tabs.add(track.name, h('nav', { class: 'list events' }, ...events.filter((e) => e.trackId === track.id).map((e) => line(e, track))));
      }
      header.replaceChildren(heading('Choose an event'), tabs.bar);
      body.replaceChildren(tabs.body, detail);
      const at = tracks.findIndex((t) => t.id === plan.event?.trackId);
      if (tracks.length > 0) tabs.show(Math.max(0, at));
    },
    focus: () => tabs.focus(),
    tab: (step) => tabs.step(step),
  };
}

/** Car, difficulty and driving aids for the chosen event. */
export function setupScreen(host: MenuHost, plan: Plan, shipped: typeof SHIPPED): Screen {
  const { view, actions } = host;
  const title = heading('');
  const page = h('div', { class: 'page' });
  const note = h('p', { class: 'note' });
  const list = h('nav', { class: 'list' });
  let controls: Control[] = [];

  const setup = (): RaceSetup => ({ eventId: plan.event!.id, difficultyId: plan.difficultyId });
  const sum = () => {
    const limit = plan.event?.ratingLimit ?? null;
    const rating = view.garage.rating ?? null;
    const tooFast = limit !== null && rating !== null && rating > limit;
    const bonus = plan.event ? (actions.bonus?.(setup()) ?? null) : null;
    note.textContent = tooFast
      ? `This event is for cars up to ${ratingText(limit)}. Yours is ${ratingText(rating)}.`
      : bonus !== null && bonus > 0
        ? `These settings pay ${Math.round(bonus * 100)} % extra.`
        : '';
    note.toggleAttribute('data-bad', tooFast);
    go.toggleAttribute('disabled', tooFast);
  };
  const go = item('To the grid', () => plan.event && actions.enter?.(setup()));
  list.append(go);

  return {
    el: h('section', { class: 'screen wide', 'aria-label': 'Before the race' }, h('header', {}, title), page, h('div', {}, note, list)),
    open() {
      const { garage, difficulties = [] } = view;
      title.textContent = plan.event?.name ?? '';
      plan.difficultyId ??= difficulties[0]?.id ?? null;
      const car = garage.cars.find((c) => c.model === garage.config.model);
      const cars = garage.cars.filter((c) => c.price === null);
      controls = [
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
      page.replaceChildren(
        ...(cars.length <= 1 && car ? [facts([['Car', garage.rating == null ? car.name : `${car.name}, ${ratingText(garage.rating)}`]])] : []),
        ...controls.map((c) => c.el),
      );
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
