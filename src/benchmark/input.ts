/**
 * Keeps the player's hands off the game during a benchmark. Installed before any of the game is loaded, so that its
 * listeners hear everything first, and the game finds no controller.
 */

/** Everything the game listens to. Not `click`: the buttons of the benchmark need it. */
const HELD_BACK = [
  'keyup', 'keypress', 'pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'mousedown', 'mousemove', 'mouseup', 'wheel', 'touchstart', 'touchmove', 'touchend',
] as const;

let keys: ((e: KeyboardEvent) => void) | null = null;
let read: () => readonly (Gamepad | null)[] = () => [];

let back: (() => boolean) | null = null;

/** Offers Esc to the screen of the benchmark first; it says whether it had something of its own to close. */
export function hearEscape(close: () => boolean): void {
  back = close;
}

/** For the screen of the benchmark itself: every key but Esc. */
export function hearKeys(listener: (e: KeyboardEvent) => void): void {
  keys = listener;
}

/** The controllers as the browser reports them. The game is given none. */
export const gamepads = (): readonly (Gamepad | null)[] => read();

/** Only the game hears nothing: what the browser itself does with a key, a click or the wheel stays. */
export function holdBack(leave: () => void): void {
  for (const type of HELD_BACK) window.addEventListener(type, (e) => e.stopImmediatePropagation(), { capture: true, passive: true });
  window.addEventListener('keydown', (e) => {
    e.stopImmediatePropagation();
    if (e.code !== 'Escape') keys?.(e);
    // A held key must not close something and then leave as well.
    else if (!e.repeat && !back?.()) leave();
  }, true);
  if (typeof navigator.getGamepads === 'function') {
    read = navigator.getGamepads.bind(navigator);
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [] });
  }
  // Nothing of the game's own page can be focused or clicked, by Tab neither.
  const ui = document.querySelector<HTMLElement>('#ui');
  if (ui) ui.inert = true;
}
