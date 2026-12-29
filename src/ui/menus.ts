import type { AutoQuality } from '../core/autoQuality';
import type { Online } from '../core/online';
import type { FrameInfo, GameContext, RenderModule, VehiclesModule } from '../core/types';
import type { GameUi, RaceSetup, SHIPPED } from '../core/ui';
import { savePreferences, type Preferences } from '../core/preferences';
import { chipLine, chipScreen, type SlowChip } from './chipNotice';
import { Flag, h } from './dom';
import { drivingHints, gearHints, keyLabel, padLabel, QUALITY_NAMES, viewHints } from './labels';
import { Navigator } from './navigation';
import { createRooms } from './online';
import { baseScreen, roomPlace } from './roomState';
import { garageScreen } from './garage';
import { depart, journey } from '../core/journey';
import { eventsScreen, firstQuestion, gridScreen, mapsScreen, setupScreen, type Go } from './race';
import { currentCondition, currentMap, currentTime, currentTrackId, firstRace, type Plan } from './routes';
import { photoScreen } from './photo';
import { replayScreen } from './replay';
import { layOut, outlineOf } from './trackMap';
import { modesScreen, pauseScreen, resultsScreen, titleScreen, type MenuHost, type Press, type Screen } from './screens';
import { settingsScreen } from './settings';
import './menu.css';

const HINT_SECONDS = 9;
type Hint = 'keys' | 'aids' | 'gears' | 'view';
const HINTS = { keys: drivingHints, gears: gearHints, view: viewHints };

export interface Menus {
  readonly open: boolean;
  /** The gamepad was used last. */
  readonly onPad: boolean;
  update(frame: FrameInfo): void;
}

/**
 * The state of the game decides which menu is at the bottom: title, pause or results. Settings and the like
 * are opened on top of it, and Back returns. In a race room the room decides instead.
 */
export function createMenus(ctx: GameContext, vehicles: VehiclesModule, root: HTMLElement, { view, actions }: GameUi, preferences: Preferences, shipped: typeof SHIPPED, calm: () => boolean, changed: () => void, chip: { readonly name: string; readonly slow: SlowChip | null }, online: Online, auto: AutoQuality, shown: RenderModule['shown']): Menus {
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
  let shownHint: Hint = 'keys';
  const pending: Hint[] = [];
  let lastFrame = 0;
  let captured: ((press: Press) => void) | null = null;

  const host: MenuHost = {
    view,
    actions,
    preferences,
    get onPad() {
      return navigator.onPad;
    },
    get selectKey() {
      return navigator.onPad ? padLabel(0) : keyLabel('Enter');
    },
    refreshHints: () => writeHints(),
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
      } else if (current !== null && screens.get(current)!.back) screens.get(current)!.back!();
      else if (base === 'pause') actions.resume();
      else if (base === 'photo') actions.photo?.(false);
      else if (base === 'replay') actions.replay?.(false);
      else if (base === 'results' || base === 'grid') actions.quit();
    },
  };

  const pauseOrResume = (): boolean => {
    // Online the race goes on: the key opens and closes a menu over it.
    if (roomPlace(online.view) === 'race') {
      if (stack.length > 0) stack.length = 0;
      else stack.push('room-race');
      present();
      // On the starting grid Escape means Back, so it is left unused here.
    } else if (mode === 'playing' && !view.session?.grid) actions.pause();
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
        if (!captured) return current !== null && screens.get(current)!.press?.(press) === true;
        captured(press);
        return true;
      },
    },
    () => {
      writeHints();
      if (hintUntil > 0) writeDrivingHint();
    },
  );

  const plan: Plan = { map: null, offer: null, difficultyId: null, condition: null, time: null };
  plan.map = currentMap();
  const start = (setup: RaceSetup) => {
    if (actions.enter) actions.enter(setup);
    else actions.start(setup.modeId);
  };
  const go: Go = (setup, track, map) => {
    if (track.id === currentTrackId() && setup.condition === currentCondition() && setup.time === currentTime()) {
      start(setup);
      return;
    }
    // The page goes dark behind the picture that the next page begins with, so that the reload reads as one move.
    const { path } = layOut(track.shape, 2);
    const cover = h('section', { class: 'screen departure' }, h('header', {}, h('h1', {}, track.name)));
    cover.querySelector('header')!.append(outlineOf(path), h('p', {}, map.name));
    root.append(cover);
    menu.inert = true;
    const leave = () => depart({ setup, map: map.name, route: track.name, path });
    if (calm()) leave();
    else cover.animate({ opacity: [0, 1] }, { duration: 320, easing: 'ease-out' }).finished.then(leave, leave);
  };
  // Chosen on the page before this one, and started as soon as the game runs.
  let arrival = journey?.setup.trackId === currentTrackId() ? journey.setup : null;
  // The browser may bring this page back from its memory, cover and all.
  window.addEventListener('pageshow', (e) => {
    if (!e.persisted) return;
    root.querySelector('.departure')?.remove();
    menu.inert = false;
  });
  screens.set('maps', mapsScreen(host, plan));
  screens.set('events', eventsScreen(host, plan));
  screens.set('setup', setupScreen(host, vehicles, plan, shipped, go));
  screens.set('grid', gridScreen(host));
  if (vehicles.garage) screens.set('garage', garageScreen(host, vehicles, ctx.camera, shipped, calm));
  if (chip.slow) screens.set('chip', chipScreen(host, chip.slow));
  screens.set('settings', settingsScreen(host, shipped, chip.name, auto, shown));
  screens.set('modes', modesScreen(host));
  if (actions.photo && actions.setPhoto && actions.takePhoto && view.photoCamera) screens.set('photo', photoScreen(host, ctx.settings, calm));
  if (actions.replay && actions.setReplay && actions.nextReplayCamera) screens.set('replay', replayScreen(host));
  screens.set('pause', pauseScreen(host));
  screens.set('results', resultsScreen(host));
  const rooms = createRooms(host, online, root, shipped);
  for (const [name, screen] of rooms.screens) screens.set(name, screen);
  // Said once, and only while it is so: the game runs at the lower level, and the player has not picked another since.
  const running = ctx.quality.name;
  let lowered: boolean | null = null;
  const loweredLine = (): string => {
    if (!preferences.qualityAuto || preferences.quality !== running) return '';
    lowered ??= auto.takeNews(running);
    return lowered ? `Driving ran slowly, so graphics are now ${QUALITY_NAMES[running]} (Settings, Graphics).` : '';
  };
  screens.set('title', titleScreen(host, () => firstQuestion(host, plan), () => firstRace(host.view)?.offer.event ?? null, () => {
    Object.assign(plan, firstRace(host.view));
    host.show('setup');
  }, chip.slow?.kind === 'built-in' ? chipLine(host, chip.slow) : null, loweredLine));
  for (const { el } of screens.values()) {
    el.hidden = true;
    menu.append(el);
  }
  menu.append(hints);
  menu.addEventListener('focusin', () => writeHints());
  root.append(menu, drivingHint);

  function writeHints(): void {
    if (current !== null) screens.get(current)!.deviceChanged?.();
    const pad = navigator.onPad;
    const hint = (key: string, text: string) => h('span', {}, h('kbd', {}, key), text);
    // A room is left by its own buttons; only its messages are put away with Back.
    const under = base?.startsWith('room-') && base !== 'room-message' ? null : base === 'pause' ? 'Resume' : base === 'title' || base === null ? null : 'Title';
    const back = stack.length > 0 ? (current === 'room-race' ? 'Continue' : 'Back') : under;
    const tabbed = current !== null && screens.get(current)!.tab !== undefined;
    const active = document.activeElement as HTMLElement | null;
    const enter = active?.dataset['enter'] ?? 'Select';
    hints.replaceChildren(
      ...(tabbed ? [h('span', {}, h('kbd', {}, pad ? padLabel(4) : 'Q'), h('kbd', {}, pad ? padLabel(5) : 'E'), 'Page')] : []),
      ...(active?.hasAttribute('data-adjust') ? [h('span', {}, h('kbd', {}, '←'), h('kbd', {}, '→'), 'Change')] : []),
      ...(enter ? [hint(pad ? padLabel(0) : keyLabel('Enter'), enter)] : []),
      ...(back ? [hint(pad ? padLabel(1) : keyLabel('Escape'), back)] : []),
    );
  }

  /** The keys on the first drive, then the gears and aids; the gear keys again when the player first changes by hand. */
  function queueHints(): void {
    const { assists } = preferences;
    // In a room the menu has no way to the assists: the keys alone, and the rest at the next drive alone.
    if (roomPlace(online.view)) {
      pending.length = 0;
      if (!preferences.hintSeen) pending.push('keys');
      return;
    }
    const manual = shipped.gearbox && assists.gearbox !== 'automatic';
    pending.length = 0;
    if (!preferences.hintSeen) {
      pending.push('keys');
      if (!manual && shipped.gearbox) pending.push('aids');
      if (shipped.cameraViews && shipped.lookBack) pending.push('view');
    }
    if (manual && !preferences.gearHintSeen) pending.push('gears');
    if (pending.length === 0) return;
    preferences.hintSeen = true;
    if (manual) preferences.gearHintSeen = true;
    savePreferences(preferences);
  }

  function writeDrivingHint(): void {
    drivingHint.toggleAttribute('data-text', shownHint === 'aids');
    if (shownHint === 'aids') {
      const pause = navigator.onPad ? padLabel(preferences.pad.pause) : keyLabel(preferences.keys.pause[0]!);
      const on = Object.entries({ abs: 'on', traction: 'on', stability: 'on' }).some(([name, value]) => preferences.assists[name as 'abs'] === value);
      drivingHint.replaceChildren(
        h('span', {}, on ? 'The car changes gear by itself, and driving aids catch most mistakes.' : 'The car changes gear by itself.'),
        h('span', {}, h('kbd', {}, pause), 'then Settings, Assists to drive without'),
      );
      return;
    }
    drivingHint.replaceChildren(
      ...HINTS[shownHint](preferences.keys, preferences.pad, navigator.onPad).map(([keys, text]) => h('span', {}, ...keys.map((k) => h('kbd', {}, k)), text)),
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
    actions.handsOff?.(next === 'room-race');
    menu.hidden = next === null;
    root.toggleAttribute('data-driving', next === null);
    if (next === null) {
      (document.activeElement as HTMLElement | null)?.blur();
      return;
    }
    const screen = screens.get(next)!;
    menu.toggleAttribute('data-picture', next === 'photo' || next === 'replay');
    menu.toggleAttribute('data-garage', next === 'garage');
    menu.toggleAttribute('data-wide', screen.el.classList.contains('wide'));
    screen.open();
    screen.el.hidden = false;
    writeHints();
    const known = remembered.get(next);
    // In a room the next press must not land on a button that leaves it, just because that one was used last.
    if (!deeper && !next.startsWith('room-') && known?.isConnected && !known.hidden) known.focus();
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
      if (arrival) {
        start(arrival);
        arrival = null;
      }
      mode = sim.mode;
      // Alone at the start there is no field to look at.
      if (view.session?.grid && view.session.grid.entrants.length < 2) actions.launch?.();
      const alone = view.replay && screens.has('replay') ? 'replay' : view.results ? 'results' : view.session?.grid ? 'grid' : view.photo && screens.has('photo') ? 'photo' : mode === 'paused' ? 'pause' : mode === 'menu' ? 'title' : null;
      const wanted = baseScreen(online.view, alone);
      if (wanted !== base) {
        if (wanted === null) queueHints();
        plan.difficultyId = view.results?.nextDifficulty ?? plan.difficultyId;
        base = wanted;
        stack.length = 0;
        present();
      }
      if (base === 'title' && stack.length === 0) {
        const next = rooms.takeWanted();
        if (next) {
          stack.push(...next);
          present();
        }
      }
      if (rooms.takeChanged() && current !== null) screens.get(current)!.changed?.();
      rooms.update();
      if (base === null && time >= hintUntil && pending.length > 0) {
        shownHint = pending.shift()!;
        hintUntil = time + HINT_SECONDS;
        writeDrivingHint();
      }
      noHint.set(current !== null || time >= hintUntil);
    },
  };
}
