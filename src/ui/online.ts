/**
 * The screens of an online race: making or joining a room, its lobby, the menu during the race, the results and the
 * messages. They only drive Online; what a player is shown is worked out in roomState.ts.
 */
import { keepIntent, readIntent, type Intent } from '../core/invite';
import {
  CODE_LENGTH, CODE_LETTERS, MAX_LAPS, MAX_PLAYERS, NAME_LENGTH, cleanName,
  type Online, type PlayerView, type RaceSettings, type Result,
} from '../core/online';
import { loadTrack } from '../core/tracks';
import type { SHIPPED } from '../core/ui';
import { VEHICLE_MODELS, type HexColor, type VehicleModelId } from '../core/vehicleConfig';
import { choice, slider, type Control } from './controls';
import { Flag, h } from './dom';
import { longDistance } from './format';
import { COLORS } from './garage';
import { padLabel } from './labels';
import {
  CIRCUIT_NAMES, TIMES, WAY_LABELS, WEATHERS,
  codeFrom, defaultName, defaultSettings, headline, inviteLink, lobbyStatus, noticeOf, playerState, raceFacts, roomPlace, standings, toApply,
  type Way,
} from './roomState';
import { heading, item, type MenuHost, type Screen } from './screens';
import './online.css';

/** A car or name changed in the lobby is sent once the player has stopped choosing: the room allows few changes. */
const SETTLE = 600;
/** A button still held from the race must not start the next one. */
const ARMED = 900;

export interface Rooms {
  readonly screens: readonly (readonly [string, Screen])[];
  /** True once after the room has told something new. */
  takeChanged(): boolean;
  /** Screens to open over the title, once it is there. */
  takeWanted(): string[] | null;
  /** Every frame. */
  update(): void;
}

/** A button of the online screens, for a row of them. */
const act = (text: string, run: () => void): HTMLButtonElement => {
  const el = item(text, run);
  el.classList.add('act');
  return el;
};
const label = (button: HTMLElement, text: string) => {
  const span = button.firstElementChild!;
  if (span.textContent !== text) span.textContent = text;
};
/**
 * A button that leaves only on its second press. The first, which B and then A on a controller can give by accident,
 * only changes what it says, until the highlight moves on.
 */
function leaving(make: (text: string, run: () => void) => HTMLButtonElement, text: string, run: () => void, again = 'Press again to leave') {
  let sure = false;
  const disarm = () => {
    sure = false;
    label(el, text);
  };
  const el = make(text, () => {
    if (sure) return run();
    sure = true;
    label(el, again);
  });
  el.addEventListener('blur', disarm);
  return {
    el,
    disarm,
    get armed() {
      return sure;
    },
    /** For Screen.back: to the button, and from it once it asks, back to `stay`. */
    back(stay: HTMLElement) {
      if (!sure) return el.focus();
      disarm();
      stay.focus();
    },
  };
}
const note = (text = '') => h('p', { class: 'note' }, text);
const column = (title: string, ...children: (Node | string)[]) => h('div', { class: 'column' }, h('h3', {}, title), ...children);

export function createRooms(host: MenuHost, online: Online, root: HTMLElement, shipped: typeof SHIPPED): Rooms {
  const { view, preferences } = host;
  let dirty = false;
  let wanted: string[] | null = null;
  /** Whether the last try was to create a room that never came about: trying again creates, not joins. */
  let unmade = false;
  let lastCode: string | null = online.view.code;
  /** Which car each player of the race had, for the results: whoever has left is no longer in the room then. */
  const cars = new Map<number, { readonly name: string; readonly model: VehicleModelId }>();

  const heard = () => {
    dirty = true;
    const { code, room } = online.view;
    if (code) lastCode = code;
    if (room) unmade = false;
    if (room && room.phase !== 'results') for (const p of room.players) cars.set(p.slot, { name: p.name, model: p.car.model });
  };
  online.subscribe(heard);
  heard();

  let fallbackName = '';
  const nameOr = (typed: string) => cleanName(typed) || preferences.name || (fallbackName ||= defaultName(crypto.getRandomValues(new Uint32Array(1))[0]!));
  const remember = (name: string) => {
    if (preferences.name === name) return;
    preferences.name = name;
    host.changed();
  };
  const carName = (model: VehicleModelId) => view.garage.cars.find((c) => c.model === model)?.name ?? model;

  /** Name, car and colour, which leave the garage and the career as they are. */
  function yours(changed: () => void, entered: () => void) {
    let model: VehicleModelId = view.garage.config.model;
    let colour: 'own' | HexColor = 'own';
    const input = h('input', { type: 'text', maxlength: String(NAME_LENGTH), autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Your name' });
    input.addEventListener('change', () => changed());
    input.addEventListener('keydown', (e) => {
      if (e.code !== 'Enter' && e.code !== 'NumpadEnter') return;
      e.preventDefault();
      changed();
      entered();
    });
    const shown = () => {
      const car = online.look(model);
      if (colour !== 'own') car.paint.primary.color = colour;
      return car;
    };
    const chip = (control: Control) => control.el.querySelector<HTMLElement>('output')!.style.setProperty('--chip', shown().paint.primary.color);
    const car = choice('Car', VEHICLE_MODELS.map((m) => [m, carName(m)] as const), () => model, (next) => {
      model = next;
      chip(paint);
      changed();
    });
    const paint: Control = choice<'own' | HexColor>('Colour', [['own', 'Standard'], ...COLORS], () => colour, (next) => {
      colour = next;
      chip(paint);
      changed();
    });
    paint.el.classList.add('paint');
    const refresh = () => {
      car.refresh();
      paint.refresh();
      chip(paint);
    };
    return {
      el: [h('label', { class: 'line name-line' }, h('span', { class: 'name' }, 'Name'), input), car.el, paint.el],
      name: () => nameOr(input.value),
      car: shown,
      open() {
        input.value = nameOr(input.value);
        refresh();
      },
      /** Takes over what the room has for this player. */
      show({ name, car: config }: PlayerView) {
        if (document.activeElement !== input) input.value = name;
        model = config.model;
        const set = config.paint.primary.color;
        colour = set === online.look(model).paint.primary.color ? 'own' : (COLORS.find(([c]) => c === set)?.[0] ?? 'own');
        refresh();
      },
    };
  }

  /** The five settings of a race, working on a copy. `least` is how many are in the room already. */
  function raceControls(get: () => RaceSettings, set: (next: RaceSettings) => void, least: () => number) {
    const laps = Array.from({ length: MAX_LAPS }, (_, i) => [String(i + 1), String(i + 1)] as const);
    const change = (part: Partial<RaceSettings>) => set({ ...get(), ...part });
    const all: Control[] = [
      choice('Circuit', CIRCUIT_NAMES, () => get().track, (track) => {
        change({ track });
        all[1]!.refresh();
      }),
      choice('Laps', laps, () => String(get().laps), (value) => change({ laps: Number(value) }), '', undefined,
        () => longDistance(get().laps * loadTrack(get().track).length, preferences.units)),
      choice('Weather', WEATHERS, () => get().weather, (weather) => change({ weather })),
      choice('Time of day', TIMES, () => get().time, (time) => change({ time })),
      choice('Most players', Array.from({ length: MAX_PLAYERS - 1 }, (_, i) => [String(i + 2), String(i + 2)] as const), () => String(get().max), (value) => {
        // Nobody in the room is shut out: up from the top goes to the fewest that holds them all, down from there to the top.
        const fewest = Math.max(2, least());
        const max = Number(value);
        change({ max: max >= fewest ? max : get().max === MAX_PLAYERS ? fewest : MAX_PLAYERS });
      }),
    ];
    return all;
  }

  /* ---------- Outside a room ---------- */

  const entry: Screen = {
    el: h('section', { class: 'screen', 'aria-label': 'Online race' }, heading('Online race'), h('div', {},
      note('Race your friends in a private room. Nothing connects until you press Create room or Join.'),
      h('nav', { class: 'list' },
        item('Create a room', () => host.show('online-create'), 'Choose the race, then send the others the link.'),
        item('Join a room', () => host.show('online-join'), 'With a code from a friend.')))),
    open() {},
  };

  const createYou = yours(() => {}, () => make.focus());
  let settings = defaultSettings();
  const createRace = raceControls(() => settings, (next) => (settings = next), () => 1);
  const make = act('Create room', () => {
    const name = createYou.name();
    remember(name);
    unmade = true;
    cars.clear();
    online.create(name, createYou.car(), settings);
  });
  const create: Screen = {
    el: h('section', { class: 'screen wide room', 'aria-label': 'Create a room' }, heading('Create a room'),
      h('div', { class: 'columns' }, column('The race', ...createRace.map((c) => c.el)), column('You', ...createYou.el)),
      h('footer', {}, note('Others in the room see your name and car.'), h('nav', { class: 'list row' }, make))),
    open() {
      createYou.open();
      createRace.forEach((c) => c.refresh());
    },
    focus: () => make.focus(),
    close: () => keepIntent(null),
  };

  const code = h('input', { type: 'text', class: 'code-field', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', 'aria-label': 'Room code', placeholder: '······' });
  const joinYou = yours(() => {}, () => join.focus());
  const join = act('Join', () => {
    const name = joinYou.name();
    remember(name);
    unmade = false;
    cars.clear();
    // The invitation is used up: the page that the room may have loaded must not take it for one to another room.
    keepIntent(null);
    online.join(code.value, name, joinYou.car());
  });
  const complete = () => join.toggleAttribute('disabled', code.value.length !== CODE_LENGTH);
  /** Puts a code, or part of one, into the field. */
  const enter = (text: string) => {
    code.value = codeFrom(text);
    complete();
  };
  const type = (letter: string) => {
    enter(code.value + letter);
    if (code.value.length === CODE_LENGTH) join.focus();
  };
  const erase = () => enter(code.value.slice(0, -1));
  code.addEventListener('input', () => enter(code.value));
  code.addEventListener('keydown', (e) => {
    if ((e.code !== 'Enter' && e.code !== 'NumpadEnter') || code.value.length !== CODE_LENGTH) return;
    e.preventDefault();
    join.click();
  });
  const pad = [...CODE_LETTERS].map((letter) => {
    const key = h('button', { type: 'button', class: 'pad-key' }, letter);
    key.addEventListener('click', () => type(letter));
    return key;
  });
  const back = h('button', { type: 'button', class: 'pad-key wide-key' }, 'Delete');
  back.addEventListener('click', erase);
  const joinHint = note();
  const joinScreen: Screen = {
    el: h('section', { class: 'screen wide room', 'aria-label': 'Join a room' }, heading('Join a room'),
      h('div', { class: 'columns' },
        column('Room code', code, joinHint, h('div', { class: 'keypad', role: 'group', 'aria-label': 'Letters of a code' }, ...pad, back)),
        column('You', ...joinYou.el)),
      h('footer', {}, note('Others in the room see your name and car.'), h('nav', { class: 'list row' }, join))),
    open() {
      const intent = readIntent();
      enter(intent && 'join' in intent ? intent.join : code.value);
      joinYou.open();
      this.deviceChanged!();
    },
    focus() {
      if (code.value.length === CODE_LENGTH) join.focus();
      else if (host.onPad) pad[0]!.focus();
      else code.focus();
    },
    close: () => keepIntent(null),
    deviceChanged() {
      joinHint.textContent = `${host.onPad ? `${padLabel(2)} deletes a letter. ` : ''}Codes have no I, O, 0 or 1.`;
    },
    press(press) {
      if ('button' in press) {
        if (press.button !== 2) return false;
        erase();
        return true;
      }
      // Typed beside the field, a letter still lands in it.
      if (/^(Key[A-Z]|Digit\d)$/.test(press.key) && !(document.activeElement instanceof HTMLInputElement)) code.focus();
      return false;
    },
  };

  /** Leaves the room, or puts its message away, and opens what comes next. */
  const leave = (next: Intent | null = null) => {
    // Kept in the tab: leaving may load the page anew.
    keepIntent(next);
    wanted = next === null ? null : ['online', 'join' in next ? 'online-join' : 'online-create'];
    online.leave();
  };

  /* ---------- In a room ---------- */

  const connectingNote = note();
  const cancel = leaving(item, 'Cancel', () => leave(), 'Press again to cancel');
  const connecting: Screen = {
    el: h('section', { class: 'screen', 'aria-label': 'Connecting' }, heading('Connecting'), h('div', {}, connectingNote, h('nav', { class: 'list' }, cancel.el))),
    open() {
      cancel.disarm();
      this.changed!();
    },
    changed() {
      const { code: room } = online.view;
      connectingNote.textContent = room ? `Room ${room}` : '';
    },
    back: () => cancel.back(cancel.el),
  };

  const shownCode = h('p', { class: 'room-code' });
  const linkField = h('input', { type: 'text', class: 'link-field', readonly: '', 'aria-label': 'Link to the room', hidden: '' });
  const copyNote = note();
  const copy = act('Copy link', () => {
    const { code: room } = online.view;
    if (!room) return;
    const link = inviteLink(room, location, !import.meta.env.DEV);
    const refused = () => {
      linkField.value = link;
      linkField.hidden = false;
      linkField.focus();
      linkField.select();
      copyNote.textContent = 'The browser did not let the game copy it. The link is selected: press Ctrl+C, or read out the code.';
    };
    if (!navigator.clipboard) return refused();
    navigator.clipboard.writeText(link).then(() => {
      label(copy, 'Link copied');
      linkField.hidden = true;
      copyNote.textContent = 'Send it to your friends.';
    }, refused);
  });

  const me = () => online.view.room?.players.find((p) => p.slot === online.view.slot) ?? null;
  let settling: ReturnType<typeof setTimeout> | null = null;
  const send = () => {
    if (settling === null) return;
    clearTimeout(settling);
    settling = null;
    if (online.view.phase !== 'lobby') return;
    const name = lobbyYou.name();
    remember(name);
    online.setCar(name, lobbyYou.car());
  };
  const lobbyYou = yours(() => {
    if (settling !== null) clearTimeout(settling);
    settling = setTimeout(send, SETTLE);
  }, () => ready.focus());

  const list = h('ul', { class: 'players' });
  const facts = h('dl', { class: 'facts' });
  const change = act('Change the race', () => host.show('room-settings'));
  const status = h('p', { class: 'note status', role: 'status' });
  const ready = act('Ready', () => {
    const own = me();
    if (!own) return;
    send();
    online.ready(!own.ready);
  });
  const quit = leaving(act, 'Leave the room', () => leave());

  const row = (player: PlayerView, hostSlot: number) => {
    const you = player.slot === online.view.slot;
    const state = playerState(player);
    return h('li', { ...(you ? { class: 'you' } : {}), 'data-state': state },
      h('i', { style: `--chip:${player.car.paint.primary.color}`, 'aria-hidden': 'true' }),
      // As text: a name is whatever its owner typed.
      h('b', {}, player.name),
      h('small', {}, h('em', {}, carName(player.car.model)), ...(you ? [h('em', { 'data-you': '' }, ', you')] : []), ...(player.slot === hostSlot ? [', host'] : [])),
      h('span', {}, state));
  };

  const lobby: Screen = {
    el: h('section', { class: 'screen wide room lobby', 'aria-label': 'Room' },
      h('header', {}, h('div', {}, heading('Room'), shownCode), h('nav', { class: 'list row' }, copy), h('div', { class: 'copied' }, linkField, copyNote)),
      h('div', { class: 'columns' },
        column('Players', list),
        column('You', ...lobbyYou.el, h('h3', {}, 'The race'), facts)),
      h('footer', {}, status, h('nav', { class: 'list row' }, ready, change, quit.el))),
    open() {
      quit.disarm();
      label(copy, 'Copy link');
      linkField.hidden = true;
      copyNote.textContent = '';
      this.changed!();
    },
    changed() {
      const { room, slot, reconnecting } = online.view;
      const own = me();
      if (!room || !own) return;
      shownCode.textContent = online.view.code ?? '';
      list.replaceChildren(...room.players.map((p) => row(p, room.host)));
      facts.replaceChildren(...raceFacts(room.settings).map(([name, value]) => h('div', {}, h('dt', {}, name), h('dd', {}, value))));
      change.hidden = room.host !== slot;
      if (settling === null) lobbyYou.show(own);
      status.textContent = lobbyStatus(room, slot);
      label(ready, own.ready ? 'Not ready yet' : 'Ready');
      ready.toggleAttribute('data-on', own.ready);
      // Nothing said on a lost line arrives.
      ready.toggleAttribute('disabled', reconnecting);
    },
    focus: () => ready.focus(),
    back: () => quit.back(ready),
  };

  let draft = defaultSettings();
  const roomRace = raceControls(() => draft, (next) => (draft = next), () => online.view.room?.players.length ?? 1);
  const apply = act('Apply', () => {
    const settings = toApply(draft, online.view);
    if (!settings) return;
    online.setSettings(settings);
    host.back();
  });
  const settingsScreen: Screen = {
    el: h('section', { class: 'screen wide room', 'aria-label': 'Race settings' }, heading('Race settings'),
      h('div', { class: 'columns' }, column('The race', ...roomRace.map((c) => c.el))),
      h('footer', {}, note('Everybody has to press Ready again. A new circuit or weather loads for a moment.'),
        h('nav', { class: 'list row' }, apply, act('Cancel', () => host.back())))),
    open() {
      draft = online.view.room?.settings ?? draft;
      roomRace.forEach((c) => c.refresh());
      this.changed!();
    },
    changed() {
      apply.toggleAttribute('disabled', toApply(draft, online.view) === null);
    },
    focus: () => roomRace[0]!.el.focus(),
  };

  const volumes: readonly Control[] = shipped.audio
    ? ([['master', 'Volume'], ['music', 'Music']] as const).map(([key, name]) =>
        slider(name, () => preferences.volume[key], (value) => {
          preferences.volume[key] = value;
          host.changed();
        }))
    : [];
  const resume = item('Continue', () => host.back());
  const giveUp = leaving(item, 'Leave the race', () => leave());
  const raceMenu: Screen = {
    el: h('section', { class: 'screen race-menu', 'aria-label': 'Online race' }, heading('Online race'), h('div', {},
      note('The race goes on. Your car is not being driven while this is open.'),
      h('nav', { class: 'list' }, resume, ...volumes.map((c) => c.el), giveUp.el))),
    open() {
      giveUp.disarm();
      volumes.forEach((c) => c.refresh());
    },
    focus: () => resume.focus(),
  };

  const order = h('div', { class: 'results', 'data-race': '' });
  let opened = 0;
  const again = act('Race again', () => {
    if (performance.now() - opened >= ARMED) online.rematch();
  });
  const leaveResults = leaving(act, 'Leave the room', () => leave());
  const carOf = (result: Result) => {
    const known = cars.get(result.slot);
    const model = known?.name === result.name ? known.model : online.view.room?.players.find((p) => p.slot === result.slot && p.name === result.name)?.car.model;
    return model ? carName(model) : '';
  };
  const results: Screen = {
    el: h('section', { class: 'screen room', 'aria-label': 'Results' }, order,
      h('footer', {}, note('Race again takes everybody back to the lobby.'), h('nav', { class: 'list row' }, again, leaveResults.el))),
    open() {
      leaveResults.disarm();
      opened = performance.now();
      this.changed!();
    },
    changed() {
      const { room } = online.view;
      if (!room?.results) return;
      const own = me();
      const cell = (text: string) => h('td', {}, text);
      order.replaceChildren(
        heading(headline(room.results, own)),
        h('table', { class: 'standings' },
          h('thead', {}, h('tr', {}, ...['', 'Driver', 'Car', 'Time'].map((t) => h('th', { scope: 'col' }, t)))),
          h('tbody', {}, ...standings(room.results, own, carOf).map((s) =>
            h('tr', s.you ? { class: 'you' } : {}, cell(s.place), cell(s.name), cell(s.car), cell(s.time))))),
      );
    },
    focus: () => again.focus(),
    back: () => leaveResults.back(again),
  };

  const messageTitle = heading('');
  const messageText = note();
  const ways = h('nav', { class: 'list' });
  const take = (way: Way) => {
    if (way === 'title') return leave();
    if (way === 'code') return leave({ join: '' });
    if (way === 'create') return leave({ create: true });
    if (way === 'reload') {
      // Whether leaving has a page to go back to or not, the game comes anew, with the code still there.
      leave(lastCode ? { join: lastCode } : null);
      return location.reload();
    }
    leave(unmade ? { create: true } : { join: lastCode ?? '' });
  };
  const message: Screen = {
    el: h('section', { class: 'screen message', 'aria-label': 'Message' }, h('header', {}, messageTitle), h('div', {}, messageText, ways)),
    open() {
      const { problem } = online.view;
      if (!problem) return;
      const notice = noticeOf(problem);
      messageTitle.textContent = notice.title;
      messageText.textContent = notice.text;
      ways.replaceChildren(...notice.ways.map((way) => item(WAY_LABELS[way], () => take(way))));
    },
    back: () => leave(),
  };

  /* A lost line is being got back: said at the top, whether a menu is up or not. */
  const lost = h('p', { class: 'net-notice', role: 'status', hidden: '' }, 'Connection lost. Getting back into the room.');
  root.append(lost);
  const noNotice = new Flag(lost, 'hidden');

  // Invited by a link, or on the way on from a message on the page before this one.
  const intent = readIntent();
  if (intent) {
    // Whoever still has a seat stays in it: createOnline has given it back already if the link was to another room.
    if (roomPlace(online.view) === null) wanted = ['online', 'join' in intent ? 'online-join' : 'online-create'];
    else keepIntent(null);
  }

  return {
    screens: [
      ['online', entry], ['online-create', create], ['online-join', joinScreen],
      ['room-connecting', connecting], ['room-lobby', lobby], ['room-settings', settingsScreen], ['room-race', raceMenu],
      ['room-results', results], ['room-message', message],
    ],
    takeChanged() {
      const changed = dirty;
      dirty = false;
      return changed;
    },
    takeWanted() {
      const next = wanted;
      wanted = null;
      return next;
    },
    update() {
      noNotice.set(!online.view.reconnecting);
    },
  };
}
