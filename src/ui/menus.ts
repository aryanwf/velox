import type { FrameInfo, GameContext, VehiclesModule } from '../core/types';
import type { GameUi, SHIPPED } from '../core/ui';
import { savePreferences, type Preferences } from '../core/preferences';
import { Flag, h } from './dom';
import { drivingHints, keyLabel, padLabel } from './labels';
import { Navigator } from './navigation';
import { garageScreen } from './garage';
import { eventsScreen, gridScreen, setupScreen, type Plan } from './race';
import { modesScreen, pauseScreen, resultsScreen, titleScreen, type MenuHost, type Press, type Screen } from './screens';
import { settingsScreen } from './settings';
import './menu.css';

const HINT_SECONDS = 9;

export interface Menus {
  readonly open: boolean;
  /** The gamepad was used last. */
  readonly onPad: boolean;
  update(frame: FrameInfo): void;
}

/**
 * The state of the game decides which menu is at the bottom: title, pause or results. Settings and the like
 * are opened on top of it, and Back returns.
 */
export function createMenus(ctx: GameContext, vehicles: VehiclesModule, root: HTMLElement, { view, actions }: GameUi, preferences: Preferences, shipped: typeof SHIPPED, calm: () => boolean, changed: () => void): Menus {
  const menu = h('div', { class: 'menu', hidden: '' });
  const hints = h('div', { class: 'hints', 'aria-hidden': 'true' });
  const drivingHint = h('div', { class: 'driving-hint', 'data-off': '' });
  const screens = new Map<string, Screen>();
  const stack: string[] = [];
  /** Where the highlight was, so that Back returns to the same line. */
  const remembered = new Map<string, HTMLElement>();
  let base: string | null = null;
  let current: string | null = null;
  let mode = '';
  let hintUntil = 0;
  let lastFrame = 0;
  let captured: ((press: Press) => void) | null = null;

  const host: MenuHost = {
    view,
    actions,
    preferences,
    get selectKey() {
      return navigator.onPad ? padLabel(0) : keyLabel('Enter');
    },
    has: (name) => screens.has(name),
    changed() {
      savePreferences(preferences);
      changed();
    },
    capture(take) {
      captured = take;
    },
    show(name) {
      stack.push(name);
      present();
    },
    back() {
      if (stack.length > 0) {
        stack.pop();
        present();
      } else if (base === 'pause') actions.resume();
      else if (base === 'results' || base === 'grid') actions.quit();
    },
  };

  const pauseOrResume = (): boolean => {
    if (mode === 'playing') actions.pause();
    else if (base === 'pause' && stack.length === 0) actions.resume();
    else return false;
    return true;
  };

  const navigator = new Navigator(
    {
      scope: () => (current === null ? null : screens.get(current)!.el),
      back: host.back,
      tab: (step) => current !== null && screens.get(current)!.tab?.(step),
      pause: (code) => preferences.keys.pause.includes(code) && pauseOrResume(),
      pausePad: (button) => button === preferences.pad.pause && pauseOrResume(),
      capture(press) {
        if (!captured) return false;
        captured(press);
        return true;
      },
    },
    () => {
      writeHints();
      if (hintUntil > 0) writeDrivingHint();
    },
  );

  const plan: Plan = { event: null, difficultyId: null };
  screens.set('events', eventsScreen(host, plan));
  screens.set('setup', setupScreen(host, plan, shipped));
  screens.set('grid', gridScreen(host));
  if (vehicles.garage) screens.set('garage', garageScreen(host, vehicles, ctx.camera, shipped, calm));
  screens.set('settings', settingsScreen(host, shipped));
  screens.set('modes', modesScreen(host));
  screens.set('pause', pauseScreen(host));
  screens.set('results', resultsScreen(host));
  screens.set('title', titleScreen(host));
  for (const { el } of screens.values()) {
    el.hidden = true;
    menu.append(el);
  }
  menu.append(hints);
  root.append(menu, drivingHint);

  function writeHints(): void {
    const pad = navigator.onPad;
    const hint = (key: string, text: string) => h('span', {}, h('kbd', {}, key), text);
    const deeper = stack.length > 0 || base !== 'title';
    const tabbed = current !== null && screens.get(current)!.tab !== undefined;
    hints.replaceChildren(
      ...(tabbed ? [h('span', {}, h('kbd', {}, pad ? padLabel(4) : 'Q'), h('kbd', {}, pad ? padLabel(5) : 'E'), 'Page')] : []),
      hint(pad ? padLabel(0) : keyLabel('Enter'), 'Select'),
      ...(deeper ? [hint(pad ? padLabel(1) : keyLabel('Escape'), stack.length > 0 ? 'Back' : base === 'pause' ? 'Resume' : 'Title')] : []),
    );
  }

  function writeDrivingHint(): void {
    drivingHint.replaceChildren(
      ...drivingHints(preferences.keys, preferences.pad, navigator.onPad).map(([keys, text]) => h('span', {}, ...keys.map((k) => h('kbd', {}, k)), text)),
    );
  }

  function present(): void {
    const next = stack.at(-1) ?? base;
    if (current !== null) {
      const from = screens.get(current)!;
      const active = document.activeElement as HTMLElement | null;
      if (active && from.el.contains(active)) remembered.set(current, active);
      from.el.hidden = true;
      if (next !== current) from.close?.();
    }
    const deeper = current === null || (next !== null && stack.includes(next));
    current = next;
    menu.hidden = next === null;
    root.toggleAttribute('data-driving', next === null);
    if (next === null) {
      (document.activeElement as HTMLElement | null)?.blur();
      return;
    }
    const screen = screens.get(next)!;
    menu.toggleAttribute('data-garage', next === 'garage');
    menu.toggleAttribute('data-wide', screen.el.classList.contains('wide'));
    screen.open();
    screen.el.hidden = false;
    writeHints();
    const known = remembered.get(next);
    if (!deeper && known?.isConnected) known.focus();
    else if (screen.focus) screen.focus();
    else navigator.controls()[0]?.focus();
    if (!calm()) {
      screen.el.animate([{ opacity: 0, transform: 'translateX(-1.2vh)' }, { opacity: 1, transform: 'none' }], { duration: 220, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
    }
  }

  const noHint = new Flag(drivingHint, 'data-off');

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && mode === 'playing') actions.pause();
  });
  window.addEventListener('gamepaddisconnected', () => {
    if (navigator.onPad && mode === 'playing') actions.pause();
  });

  return {
    get open() {
      return current !== null;
    },
    get onPad() {
      return navigator.onPad;
    },
    update({ sim, time }) {
      const now = performance.now();
      navigator.poll(now);
      if (current !== null) screens.get(current)!.update?.(now, Math.min(0.1, (now - lastFrame) / 1000), navigator.stick);
      lastFrame = now;
      mode = sim.mode;
      const wanted = view.results ? 'results' : view.session?.grid ? 'grid' : mode === 'paused' ? 'pause' : mode === 'menu' ? 'title' : null;
      if (wanted !== base) {
        if (mode === 'playing' && !preferences.hintSeen) {
          preferences.hintSeen = true;
          savePreferences(preferences);
          hintUntil = time + HINT_SECONDS;
          writeDrivingHint();
        }
        base = wanted;
        stack.length = 0;
        present();
      }
      noHint.set(mode !== 'playing' || time >= hintUntil);
    },
  };
}
