import { FRAME_RATES, savePreferences, type FrameRateShown, type Preferences } from '../core/preferences';
import { Flag, h } from './dom';
import { FrameMeter } from './frameMeter';
import './frameRate.css';

/** Sent on the document when the key has changed the setting. */
export const FRAME_RATE_CHANGED = 'frame-rate-changed';

type KeyPress = Pick<KeyboardEvent, 'code' | 'repeat' | 'ctrlKey' | 'metaKey' | 'altKey'>;

/** What a key press changes the setting to, or null when it is not meant for it. */
export function frameRateAfter(shown: FrameRateShown, press: KeyPress, keys: readonly string[]): FrameRateShown | null {
  if (press.repeat || press.ctrlKey || press.metaKey || press.altKey || !keys.includes(press.code)) return null;
  return FRAME_RATES[(FRAME_RATES.indexOf(shown) + 1) % FRAME_RATES.length]!;
}

export interface FrameRateIndicator {
  /** After each picture of the running game, with the time it was asked for. */
  drawn(now: number): void;
}

/** The second line of the long form: what is really drawn, the share of the full picture, and the chip. */
export function sizeText(drawn: { readonly x: number; readonly y: number }, full: { readonly width: number; readonly height: number }, chip: string): string {
  const text = `${drawn.x}×${drawn.y} · ${Math.round((drawn.x / full.width) * 100)} % of ${full.width}×${full.height}`;
  return chip ? `${text} · ${chip}` : text;
}

/** Text that touches the page only when it changes. */
function field(): { node: Text; set(text: string): void } {
  const node = document.createTextNode('');
  return {
    node,
    set(text) {
      if (node.data !== text) node.data = text;
    },
  };
}

/** Small figures in the top corner. `away` says when they are out of place, as in photo mode. */
export function createFrameRate(
  root: HTMLElement,
  preferences: Preferences,
  drawnSize: { readonly x: number; readonly y: number },
  canvas: HTMLCanvasElement,
  chip: string,
  away: () => boolean,
): FrameRateIndicator {
  const [fps, low, ms, size] = [field(), field(), field(), field()];
  const sizeLine = h('div', {}, size.node);
  const el = h('div', { class: 'frame-rate', hidden: '', 'aria-hidden': 'true' },
    h('div', {}, h('b', {}, fps.node), ' fps', h('span', {}, '1% low'), ' ', h('b', {}, low.node), h('b', { class: 'frame-ms' }, ms.node), ' ms'),
    sizeLine);
  root.append(el);

  const meter = new FrameMeter();
  const hidden = new Flag(el, 'hidden');
  const short = new Flag(sizeLine, 'hidden');
  let mode: FrameRateShown = 'off';
  let known = false;
  document.addEventListener('visibilitychange', () => meter.skip());
  // Not in the capture phase: a key that is being bound in the settings never gets here.
  window.addEventListener('keydown', (e) => {
    const target = e.target as Element | null;
    if (away() || target?.closest?.('input, select, textarea')) return;
    const keys = preferences.keys.frameRate;
    const next = frameRateAfter(preferences.frameRate, e, keys);
    // A key such as F3 or F5 is not to reach the browser too, even when held; Enter and Space still press a focused button.
    if (!e.ctrlKey && !e.metaKey && !e.altKey && keys.includes(e.code) && !target?.closest?.('button')) e.preventDefault();
    if (next === null) return;
    preferences.frameRate = next;
    savePreferences(preferences);
    document.dispatchEvent(new Event(FRAME_RATE_CHANGED));
  });

  return {
    drawn(now) {
      const wanted = preferences.frameRate;
      if (wanted === 'off') {
        if (mode !== 'off') hidden.set(true);
        mode = wanted;
        return;
      }
      if (away()) {
        meter.skip();
        hidden.set(true);
        return;
      }
      if (mode === 'off') {
        meter.reset();
        known = false;
      }
      const switched = wanted !== mode;
      mode = wanted;
      const values = meter.add(now);
      if (values) {
        known = true;
        fps.set(String(Math.round(values.fps)));
        low.set(String(Math.round(values.low)));
        ms.set(values.ms.toFixed(1));
      }
      short.set(wanted === 'short');
      if (wanted === 'long' && (values || switched)) size.set(sizeText(drawnSize, canvas, chip));
      hidden.set(!known);
    },
  };
}
