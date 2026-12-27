import type { GraphicsSettings, PhotoLook } from '../core/settings';
import { PHOTO_RANGE, type PhotoSettings } from '../core/ui';
import { choice, stepper } from './controls';
import { h } from './dom';
import { reach } from './garage';
import { keyLabel, padLabel } from './labels';
import type { MenuHost, Press, Screen } from './screens';

const LOOKS: readonly (readonly [PhotoLook, string])[] = [['natural', 'Natural'], ['warm', 'Warm'], ['cold', 'Cold'], ['mono', 'Black and white']];
const DEGREE = Math.PI / 180;

/** Half the height of a picture on 35 mm film: lenses are named by what they would be called on such a camera. */
const HALF_FILM = 12;
export const lensName = (degrees: number): number => HALF_FILM / Math.tan((degrees * DEGREE) / 2);
export const lensAngle = (millimetres: number): number => (2 * Math.atan(HALF_FILM / millimetres)) / DEGREE;

/** Where the camera stands at first, in radians from behind. The game turns it there. */
const FIRST_TURN = 0.65;

/** What the keys and buttons do besides Back. X and Y are free: nobody drives while taking pictures. */
const SHORTCUTS = { save: { key: 'KeyS', button: 2 }, hide: { key: 'KeyH', button: 3 }, leave: { key: 'Escape', button: 1 } } as const;

/** A slim bar under the picture. Turning around the car is the game's: drag, or the right stick. */
export function photoScreen(host: MenuHost, graphics: GraphicsSettings, calm: () => boolean): Screen {
  const { view, actions } = host;
  const now = () => view.photoCamera!;
  const set = (change: Partial<PhotoSettings>) => actions.setPhoto!(change);
  const [near, far] = PHOTO_RANGE.distance;
  const [long, wide] = PHOTO_RANGE.lens;
  const tilt = Math.round(PHOTO_RANGE.tilt[1] / DEGREE);
  const controls = [
    stepper('Distance', { min: near, max: far, step: 0.2 }, () => now().distance, (distance) => set({ distance }), (v) => `${v.toFixed(1)} m`),
    stepper('Lens', { min: Math.ceil(lensName(wide)), max: Math.floor(lensName(long)), step: 1 }, () => lensName(now().lens), (v) => set({ lens: lensAngle(v) }), (v) => `${Math.round(v)} mm`),
    stepper('Tilt', { min: -tilt, max: tilt, step: 1 }, () => now().tilt / DEGREE, (v) => set({ tilt: v * DEGREE }), (v) => `${Math.round(v) || 0}°`),
    choice('Look', LOOKS, () => graphics.look, (look) => (graphics.look = look)),
  ];

  const flash = h('div', { class: 'photo-flash', 'aria-hidden': 'true' });
  const take = () => {
    actions.takePhoto!();
    flash.animate({ opacity: [calm() ? 0.15 : 0.6, 0] }, 260);
  };
  let hidden = false;
  const hide = (on: boolean) => {
    hidden = on;
    el.toggleAttribute('data-hidden', on);
    document.body.style.cursor = on ? 'none' : '';
  };
  const button = (name: keyof typeof SHORTCUTS, text: string, run: () => void) => {
    const key = h('kbd');
    const line = h('button', { type: 'button', class: 'photo-button' }, key, text);
    line.addEventListener('click', run);
    return { line, name: () => (key.textContent = host.onPad ? padLabel(SHORTCUTS[name].button) : keyLabel(SHORTCUTS[name].key)) };
  };
  const buttons = [button('save', 'Save picture', take), button('hide', 'Hide everything', () => hide(!hidden)), button('leave', 'Back', () => host.back())];

  const bar = h('div', { class: 'photo-bar' }, ...controls.map((c) => c.el), h('div', { class: 'photo-buttons' }, ...buttons.map((b) => b.line)));
  const el = h('section', { class: 'screen photo', 'aria-label': 'Photo', 'data-row': '' }, flash, bar);

  // A tap brings the bar back; a drag still turns the camera.
  let from = { x: 0, y: 0 };
  const down = (e: PointerEvent) => (from = { x: e.clientX, y: e.clientY });
  const up = (e: PointerEvent) => {
    if (hidden && Math.hypot(e.clientX - from.x, e.clientY - from.y) < 6) hide(false);
  };
  let shown = '';
  const refresh = () => controls.forEach((c) => c.refresh());

  return {
    el,
    open() {
      hide(false);
      // An upright picture is narrow: from the usual distance the ends of the car would be cut off.
      const half = Math.tan((now().lens * DEGREE) / 2) * (window.innerWidth / window.innerHeight);
      set({ distance: Math.max(now().distance, reach(view.garage.config.model, FIRST_TURN, half * 0.94)) });
      refresh();
      window.addEventListener('pointerdown', down);
      window.addEventListener('pointerup', up);
    },
    close() {
      hide(false);
      graphics.look = 'natural';
      window.removeEventListener('pointerdown', down);
      window.removeEventListener('pointerup', up);
    },
    // Q and E, or the shoulder buttons.
    tab(step) {
      set({ tilt: now().tilt - step * 2 * DEGREE });
    },
    press(press: Press) {
      const is = (name: keyof typeof SHORTCUTS) => ('key' in press ? press.key === SHORTCUTS[name].key : press.button === SHORTCUTS[name].button);
      const again = 'key' in press && press.repeat === true;
      if (is('leave')) {
        if (!hidden) return false;
        if (!again) hide(false);
      } else if (is('save')) {
        if (!again) take();
      } else if (is('hide')) {
        if (!again) hide(!hidden);
      } else return false;
      return true;
    },
    deviceChanged: () => buttons.forEach((b) => b.name()),
    // The wheel and the shoulder buttons change the values as well.
    update() {
      const { distance, lens, tilt: turned } = now();
      const state = `${distance} ${lens} ${turned}`;
      if (state === shown) return;
      shown = state;
      refresh();
    },
  };
}
