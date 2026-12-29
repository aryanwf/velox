import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Online, OnlineView } from '../../src/core/online';
import { defaultPreferences } from '../../src/core/preferences';
import { SHIPPED } from '../../src/core/ui';
import { defaultVehicleConfig } from '../../src/core/vehicleConfig';
import { Navigator } from '../../src/ui/navigation';
import { createRooms } from '../../src/ui/online';
import { defaultSettings } from '../../src/ui/roomState';
import type { MenuHost } from '../../src/ui/screens';
import { Fake } from './page';

const buttons = Array.from({ length: 17 }, () => ({ value: 0 }));
let keys: EventTarget;

beforeEach(() => {
  keys = new EventTarget();
  vi.stubGlobal('window', keys);
  vi.stubGlobal('document', { activeElement: null, createElement: (tag: string) => new Fake(tag), createTextNode: () => ({}) });
  vi.stubGlobal('HTMLInputElement', class {});
  vi.stubGlobal('navigator', { getGamepads: () => [{ connected: true, mapping: 'standard', buttons, axes: [0, 0, 0, 0] }] });
});
afterEach(() => void vi.unstubAllGlobals());

/** One screen of a room with two players, driven by the real navigation. */
function room(name: 'room-connecting' | 'room-lobby' | 'room-results') {
  const players = ['Ada', 'Bo'].map((driver, slot) => ({ slot, name: driver, car: defaultVehicleConfig('h7'), ready: false, online: true, grid: slot, finish: null, out: null }));
  const results = name === 'room-results' ? players.map((p, i) => ({ slot: p.slot, name: p.name, place: i + 1, time: 60_000, status: 'finished' as const })) : null;
  const view: OnlineView = {
    code: 'ABC234', phase: results ? 'results' : 'lobby', slot: 1, reconnecting: false, roundTrip: null, problem: null,
    room: { phase: results ? 'results' : 'lobby', settings: defaultSettings(), seed: 1, stateRate: 20, host: 0, start: null, players, results },
  };
  const leave = vi.fn();
  const online = { view, leave, subscribe: () => () => {}, look: () => defaultVehicleConfig('h7') } as unknown as Online;
  const host = { view: { garage: { cars: [], config: defaultVehicleConfig('h7') } }, preferences: defaultPreferences(), onPad: true, has: () => true, changed() {} } as unknown as MenuHost;
  const screen = new Map(createRooms(host, online, new Fake('div') as unknown as HTMLElement, SHIPPED).screens).get(name)!;
  const el = screen.el as unknown as Fake;
  const pages = new Navigator({ scope: () => screen.el, back: () => screen.back!(), tab() {}, pause: () => false, pausePad: () => false, capture: () => false }, () => {});
  screen.open();
  if (screen.focus) screen.focus();
  else pages.controls()[0]!.focus();
  let time = 0;
  const tap = (button: number) => {
    buttons[button]!.value = 1;
    pages.poll((time += 1000));
    buttons[button]!.value = 0;
    pages.poll((time += 16));
  };
  const active = () => document.activeElement as unknown as Fake;
  const quit = el.all.find((e) => e.tag === 'button' && e.firstElementChild?.textContent === (name === 'room-connecting' ? 'Cancel' : 'Leave the room'))!;
  const says = () => quit.firstElementChild!.textContent;
  return { screen, tap, active, quit, says, leave, start: active() };
}

describe.each(['room-lobby', 'room-results'] as const)('Leaving a room from %s', (name) => {
  it('takes a second press after B and then A on a controller', () => {
    const { tap, active, quit, says, leave } = room(name);
    tap(1);
    expect(active()).toBe(quit);
    tap(0);
    expect(leave).not.toHaveBeenCalled();
    expect(says()).toBe('Press again to leave');
    tap(0);
    expect(leave).toHaveBeenCalledTimes(1);
  });

  it('is called off by B, which goes back to where the highlight was', () => {
    const { tap, active, says, leave, start } = room(name);
    tap(1);
    tap(0);
    tap(1);
    expect(active()).toBe(start);
    expect(says()).toBe('Leave the room');
    expect(leave).not.toHaveBeenCalled();
  });

  it('takes a second Enter after Escape, and a second click with the mouse', () => {
    const { active, quit, says, leave, start } = room(name);
    keys.dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { code: 'Escape', repeat: false }));
    expect(active()).toBe(quit);
    // Enter clicks the button that has the focus: the browser does that.
    active().click();
    expect(leave).not.toHaveBeenCalled();
    // The pointer moves on to something else, and comes back.
    start.focus();
    expect(says()).toBe('Leave the room');
    quit.click();
    expect(leave).not.toHaveBeenCalled();
    quit.click();
    expect(leave).toHaveBeenCalledTimes(1);
  });
});

it('takes a second press to cancel connecting after B and then A on a controller', () => {
  const { tap, says, leave } = room('room-connecting');
  tap(1);
  tap(0);
  expect(leave).not.toHaveBeenCalled();
  expect(says()).toBe('Press again to cancel');
  tap(1);
  expect(says()).toBe('Cancel');
  tap(0);
  tap(0);
  expect(leave).toHaveBeenCalledTimes(1);
});
