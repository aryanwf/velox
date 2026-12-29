import type { Preferences } from '../core/preferences';
import type { EventInfo, Figure, ModeInfo, ResultsView, SaveNotice, UiActions, UiView } from '../core/ui';
import { h, Ticks } from './dom';
import { delta, figure, lapTime, ordinal, rewindsText, thousands } from './format';

/** One full-screen menu. */
export interface Screen {
  readonly el: HTMLElement;
  /** Fills the screen with current values, before it appears. */
  open(): void;
  /** Runs when the screen is left. */
  close?(): void;
  /** What to highlight when the screen appears, if not its first control. */
  focus?(): void;
  tab?(step: -1 | 1): void;
  /** Sees every key and button first. True when it was used. */
  press?(press: Press): boolean;
  /** Names its keys again, for the device in use. */
  deviceChanged?(): void;
  /** Escape or B on a screen with nothing beneath it, where leaving must not happen by accident. */
  back?(): void;
  /** The room of an online race has told something new while this screen was open. */
  changed?(): void;
  /** Every frame while it is open. `stick` is the right stick, -1..1. */
  update?(now: number, seconds: number, stick: { readonly x: number; readonly y: number }): void;
}

/** A key or gamepad button, as handed to a screen that waits for one. */
export type Press = { readonly key: string; readonly repeat?: boolean } | { readonly button: number };

export interface MenuHost {
  readonly view: UiView;
  readonly actions: UiActions;
  readonly preferences: Preferences;
  /** The gamepad was used last. */
  readonly onPad: boolean;
  /** What selects: Enter, or the button of the gamepad in use. */
  readonly selectKey: string;
  /** After what Enter does has changed. `data-enter` on a control names it; empty means nothing. */
  refreshHints(): void;
  /** Whether that screen exists. */
  has(name: string): boolean;
  show(name: string): void;
  back(): void;
  /** Saves the preferences and lets everything that shows them follow. */
  changed(): void;
  /** Sends every key and button to `take` until it is called with null. */
  capture(take: ((press: Press) => void) | null): void;
}

/** A line in a menu list. While focused it is a green stripe that enters from the edge of the screen. */
export function item(label: string, run: () => void, note = ''): HTMLButtonElement {
  const el = h('button', { type: 'button', class: 'item' }, h('span', {}, label));
  if (note) el.append(h('small', {}, note));
  el.addEventListener('click', () => {
    // Not every click brings the highlight along, and Back returns to where it was.
    el.focus();
    run();
  });
  return el;
}

export const heading = (text: string) => h('h2', { class: 'heading' }, text);

/** The tail light of the car: a thin bar over two banks of ticks. */
export function tailLight(): HTMLElement {
  const banks = [new Ticks(14), new Ticks(14)];
  for (const bank of banks) bank.set(1);
  return h('div', { class: 'tail-light', 'aria-hidden': 'true' }, ...banks.map((bank) => bank.el));
}

const CREDITS = 'Credits and licences';

/**
 * A gamepad button is no gesture to the browser, so the click that it makes may not open a tab, and nothing says so.
 * The link then asks for a key or the mouse, which may.
 */
function creditsLink(): HTMLElement {
  const link = h('a', { class: 'credits-link', href: 'licences.txt', target: '_blank', rel: 'noopener', 'data-corner': '' }, CREDITS);
  link.addEventListener('click', (e) => {
    const blocked = navigator.userActivation?.isActive === false;
    if (blocked) e.preventDefault();
    link.textContent = blocked ? 'Press Enter or click to open the credits' : CREDITS;
  });
  link.addEventListener('blur', () => (link.textContent = CREDITS));
  return link;
}

/** Events that reputation above `from` and up to `to` opens, the next one first. */
const opens = (view: UiView, from: number, to: number) =>
  (view.events ?? []).filter((e) => (e.reputation ?? 0) > from && (e.reputation ?? 0) <= to).sort((a, b) => a.reputation! - b.reputation!);

/** Credits, reputation and what it opens next. */
function standing(view: UiView): string {
  const { reputation, garage } = view;
  if (reputation == null) return '';
  const next = opens(view, reputation, Infinity)[0];
  const have = [...(garage.credits === null ? [] : [`${thousands(garage.credits)} cr`]), `${thousands(reputation)} reputation`].join(', ');
  return next ? `${have}. ${next.name} opens at ${thousands(next.reputation!)}.` : have;
}

const SAVE_NOTICES: Record<SaveNotice, string> = {
  earlier: 'Your saved game could not be read, so an earlier copy of it was loaded. The damaged one is kept: Settings, Save game.',
  restarted: 'Your saved game could not be read, so this is a new game. The damaged one is kept: Settings, Save game.',
  kept: 'A saved game that could not be read has been put aside: Settings, Save game.',
  newer: 'Your saved game is from a newer version of Velox. Playing here saves without what is new; a copy is kept: Settings, Save game.',
  untouched: 'Your saved game is damaged or from a newer version, and there is no room to copy it. It is left as it is: progress is not being saved.',
  unsaved: 'This browser does not let Velox save, so progress is lost when the page closes.',
};

/** `ask` names the first screen of a race, or null when there is no map or route to choose. `first` is a new player's first race, and `begin` leads to it. `warning` is a line in the corner that may hide itself. `news` is a line for the player, or ''. */
export function titleScreen(host: MenuHost, ask: () => string | null, first: () => EventInfo | null, begin: () => void, warning: { readonly el: HTMLElement; refresh(): void } | null = null, news: () => string = () => ''): Screen {
  const best = h('p', { class: 'note' });
  const told = h('p', { class: 'note', role: 'status' });
  const saved = h('p', { class: 'save-line', role: 'status' });
  const drive = item('Drive', () => {
    const { modes } = host.view;
    const question = ask();
    // With one mode there is nothing to choose.
    if (question) host.show(question);
    else if (modes.length === 1) host.actions.start(modes[0]!.id);
    else host.show('modes');
  });
  const start = item('First race', begin, ' ');
  const list = h('nav', { class: 'list' }, drive, start);
  if (host.has('online')) list.append(item('Online race', () => host.show('online')));
  if (host.has('garage')) list.append(item('Garage', () => host.show('garage')));
  if (host.has('settings')) list.append(item('Settings', () => host.show('settings')));
  const el = h('section', { class: 'screen title', 'aria-label': 'Title' }, h('header', {}, h('h1', {}, 'Velox'), tailLight()), h('div', {}, told, best, list));
  el.append(creditsLink());
  // Outside the list and after it, so that it is not highlighted by itself; Up from the first line reaches it.
  el.append(h('div', { class: 'corner' }, saved, ...(warning ? [warning.el] : [])));
  return {
    el,
    open() {
      warning?.refresh();
      told.textContent = news();
      const { saveNotice } = host.view;
      saved.textContent = saveNotice ? SAVE_NOTICES[saveNotice] : '';
      const only = host.view.modes.length === 1 ? host.view.modes[0]!.best : null;
      const event = first();
      start.hidden = event === null;
      if (event) {
        start.lastElementChild!.textContent = `${event.name}. ${event.summary}`;
        best.textContent = 'Races pay credits, which buy upgrades in the garage, and reputation, which opens more events.';
        return;
      }
      best.textContent = standing(host.view) || (only ? `${only.label} ${figure(only, host.preferences.units)}` : '');
    },
  };
}

export function modesScreen(host: MenuHost): Screen {
  const list = h('nav', { class: 'list modes' });
  const row = (mode: ModeInfo) => {
    const el = item(mode.name, () => host.actions.start(mode.id), mode.summary);
    if (mode.best) el.append(h('small', { class: 'best' }, `${mode.best.label} ${figure(mode.best, host.preferences.units)}`));
    return el;
  };
  return {
    el: h('section', { class: 'screen', 'aria-label': 'Choose a mode' }, heading('Choose a mode'), list),
    open: () => list.replaceChildren(...host.view.modes.map(row)),
  };
}

export function pauseScreen(host: MenuHost): Screen {
  const { actions } = host;
  const end = item('End run', () => actions.finish());
  const skip = actions.nextTrack ? item('Next track', () => actions.nextTrack!(), ' ') : null;
  const playing = () => {
    const { music } = host.view;
    const text = music?.on ? `Playing ${music.track}` : 'Music is off';
    const line = skip?.lastElementChild;
    if (line && line.textContent !== text) line.textContent = text;
  };
  const list = h('nav', { class: 'list' },
    item('Resume', () => actions.resume()),
    item('Restart', () => actions.restart()),
    ...(host.has('photo') ? [item('Photo', () => actions.photo!(true))] : []),
    ...(host.has('settings') ? [item('Settings', () => host.show('settings'))] : []),
    ...(skip ? [skip] : []),
    end,
  );
  const left = h('p', { class: 'note' });
  return { el: h('section', { class: 'screen', 'aria-label': 'Paused' }, heading('Paused'), h('div', {}, left, list)),
    update: playing,
    open() {
      playing();
      const { session } = host.view;
      left.textContent = session?.rewind ? `${rewindsText(session.rewind.left)}${session.rewind.left === null ? '' : ' left'}` : '';
      // In a race this gives up the place.
      end.firstElementChild!.textContent = session?.place ? 'Retire' : 'End run';
    },
  };
}

export function resultsScreen(host: MenuHost): Screen {
  const { actions } = host;
  const summary = h('div', { class: 'results' });
  const watch = item('Watch replay', () => actions.replay!(true));
  watch.classList.add('watch');
  const list = h('nav', { class: 'list' }, item('Drive again', () => actions.restart()), watch, item('Title screen', () => actions.quit()));
  const next = h('p', { class: 'note', 'data-next': '' });
  /** The winner's time, then the distance behind the winner. */
  const order = (r: ResultsView) => {
    const cars = r.standings ?? [];
    if (cars.length === 0) return [];
    const first = cars[0]!.seconds;
    const cell = (text: string) => h('td', {}, text);
    // After giving up, the others are still on the road.
    const over = cars.find((c) => c.player)?.seconds !== null;
    const laps = cars.some((c) => c.bestLap !== null);
    const rows = cars.map((c) =>
      h('tr', c.player ? { class: 'you' } : {},
        cell(c.place === null ? '' : String(c.place)), cell(c.name), cell(c.car),
        cell(c.seconds === null ? (over || c.player ? 'Out' : 'Driving') : c.place === 1 || first === null ? lapTime(c.seconds) : delta(c.seconds - first)),
        ...(laps ? [cell(c.bestLap === null ? '' : lapTime(c.bestLap))] : []),
      ));
    const head = h('tr', {}, ...['', 'Driver', 'Car', 'Time', ...(laps ? ['Best lap'] : [])].map((t) => h('th', { scope: 'col' }, t)));
    return [h('table', { class: 'standings' }, h('thead', {}, head), h('tbody', {}, ...rows))];
  };
  const fill = (r: ResultsView) => {
    const { units } = host.preferences;
    const row = (f: Figure) => h('div', {}, h('dt', {}, f.label), h('dd', {}, figure(f, units)));
    const race = (r.standings?.length ?? 0) > 0;
    // The table has the times already, and beside it only what happened is worth a line.
    const figures = race ? r.figures.filter((f) => f.unit !== 'seconds' && f.value !== 0) : r.figures;
    const rows = [...figures, ...r.rewards.filter((f) => f.unit === 'credits')].map(row);
    const paid = r.rewards.filter((f) => f.unit === 'credits');
    if (paid.length > 1) {
      const value = paid.reduce((sum, f) => sum + f.value, 0);
      rows.push(h('div', { class: 'total' }, h('dt', {}, 'Total'), h('dd', {}, figure({ label: '', value, unit: 'credits' }, units))));
    }
    // Reputation comes with the credits but is not part of their sum.
    rows.push(...r.rewards.filter((f) => f.unit !== 'credits').map(row));
    const gained = r.rewards.find((f) => f.label === 'Reputation')?.value ?? 0;
    const now = host.view.reputation ?? 0;
    const opened = gained > 0 ? opens(host.view, now - gained, now) : [];
    if (opened.length > 0) rows.push(h('div', { class: 'total' }, h('dt', {}, 'Now open'), h('dd', {}, opened.map((e) => e.name).join(', '))));
    // Whoever did not finish has no place worth a headline.
    const out = r.standings?.find((c) => c.player)?.seconds === null;
    const placed = r.place !== null && !out;
    summary.replaceChildren(
      ...(placed ? [h('p', { class: 'note' }, r.title)] : []),
      heading(r.place && placed ? `${ordinal(r.place.now)} of ${r.place.of}` : r.title),
      // A trial without a finished lap has no time to show.
      ...(r.headline.unit === 'seconds' && r.headline.value <= 0 ? [] : [h('p', { class: 'headline' }, h('small', {}, r.headline.label), h('span', {}, r.headline.unit === 'seconds' ? lapTime(r.headline.value) : figure(r.headline, units)), ...(r.headline.record ? [h('b', {}, 'New best')] : []), ...(r.rewinds ? [h('em', {}, `With rewind, not a best ${r.headline.unit === 'seconds' ? 'time' : r.headline.unit === 'points' ? 'score' : 'result'}`)] : []))]),
      ...order(r),
      h('dl', {}, ...rows),
    );
    const level = host.view.difficulties?.find((d) => d.id === r.nextDifficulty);
    next.textContent = level ? `You won. Try ${level.name} next: ${level.summary.charAt(0).toLowerCase()}${level.summary.slice(1)}` : '';
    watch.hidden = !(r.replay && host.has('replay'));
    summary.toggleAttribute('data-race', race);
  };
  return {
    el: h('section', { class: 'screen', 'aria-label': 'Results' }, summary, h('div', {}, next, list)),
    open: () => host.view.results && fill(host.view.results),
  };
}
