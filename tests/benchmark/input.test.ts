import { afterEach, describe, expect, it, vi } from 'vitest';
import { gamepads, hearEscape, hearKeys, holdBack } from '../../src/benchmark/input';
import { padPresses } from '../../src/benchmark/screen';

afterEach(() => vi.unstubAllGlobals());

/** A page with one controller, as the benchmark finds it before the game is loaded. */
function page() {
  const held: number[] = [];
  const pad = { connected: true, mapping: 'standard', get buttons() { return Array.from({ length: 17 }, (_, i) => ({ value: held.includes(i) ? 1 : 0 })); } };
  const browser = { getGamepads: () => [null, pad] };
  const events = new EventTarget();
  const ui = { inert: false };
  vi.stubGlobal('navigator', browser);
  vi.stubGlobal('window', events);
  vi.stubGlobal('document', { querySelector: () => ui });
  const leave = vi.fn();
  holdBack(leave);
  return { browser, events, held, ui, leave, pad };
}

const key = (type: string, code: string) => Object.assign(new Event(type), { code });

describe('the player\'s hands during the benchmark', () => {
  it('lets no key, mouse or wheel through to whoever listens later', () => {
    const { events, leave } = page();
    const game = vi.fn();
    const own = vi.fn();
    const clicks = vi.fn();
    for (const type of ['keydown', 'keyup', 'pointerdown', 'pointermove', 'mousedown', 'wheel', 'touchstart']) events.addEventListener(type, game, true);
    events.addEventListener('click', clicks);
    hearKeys(own);
    for (const type of ['keyup', 'pointerdown', 'pointermove', 'mousedown', 'wheel', 'touchstart', 'click']) events.dispatchEvent(new Event(type));
    for (const code of ['KeyP', 'KeyI', 'KeyC', 'Enter']) events.dispatchEvent(key('keydown', code));
    expect(game).not.toHaveBeenCalled();
    expect(clicks).toHaveBeenCalledTimes(1);
    expect(own).toHaveBeenCalledTimes(4);
    expect(leave).not.toHaveBeenCalled();
    events.dispatchEvent(key('keydown', 'Escape'));
    expect(leave).toHaveBeenCalledTimes(1);
  });

  it('closes what the benchmark has open with Esc before it leaves, and not both with one held key', () => {
    const { events, leave } = page();
    let open = true;
    hearEscape(() => {
      const had = open;
      open = false;
      return had;
    });
    events.dispatchEvent(key('keydown', 'Escape'));
    events.dispatchEvent(Object.assign(key('keydown', 'Escape'), { repeat: true }));
    expect(leave).not.toHaveBeenCalled();
    events.dispatchEvent(key('keydown', 'Escape'));
    expect(leave).toHaveBeenCalledTimes(1);
  });

  it('gives the game no controller and its page no focus', () => {
    const { browser, ui, pad } = page();
    expect(browser.getGamepads()).toEqual([]);
    expect(gamepads()).toEqual([null, pad]);
    expect(ui.inert).toBe(true);
  });

  it('counts a button of the controller once, when it goes down', () => {
    const { held } = page();
    const presses = padPresses();
    expect(presses()).toEqual([]);
    held.push(9);
    expect(presses()).toEqual([9]);
    expect(presses()).toEqual([]);
    held.push(1);
    expect(presses()).toEqual([1]);
    held.length = 0;
    expect(presses()).toEqual([]);
  });
});
