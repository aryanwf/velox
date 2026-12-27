import { afterEach, describe, expect, it, vi } from 'vitest';
import { readOptions } from '../../src/benchmark/plan';
import { resultScreen } from '../../src/benchmark/screen';

const at = vi.hoisted(() => ({ keys: (_: unknown) => {}, shown: false }));
vi.mock('../../src/ui/dom', () => ({ h: () => ({ addEventListener() {}, focus() {}, click() {} }) }));
vi.mock('../../src/benchmark/input', () => ({
  gamepads: () => [],
  hearEscape() {},
  hearKeys: (listener: (e: unknown) => void) => (at.keys = listener),
}));
vi.mock('../../src/benchmark/viewer', () => ({
  pictureViewer: () => ({
    get shown() {
      return at.shown;
    },
    key: (code: string) => code === 'ArrowLeft',
  }),
}));

afterEach(() => vi.unstubAllGlobals());

describe('the keys of the result screen', () => {
  it('leaves the browser every key that the open viewer does not use', () => {
    vi.stubGlobal('document', { body: { append() {} }, activeElement: null });
    vi.stubGlobal('requestAnimationFrame', () => 0);
    const machine = { version: 'a', chip: 'b', browser: 'c', refresh: 60, window: [800, 600] as const, pixelRatio: 1, scene: [800, 600] as const };
    resultScreen(machine, readOptions('?benchmark=compare'), { results: [], machine, restarted: false, startedOver: false }, '', { again() {}, back() {} }, [{ name: 'City', pictures: new Map() }]);
    const taken = (code: string, ctrlKey = false) => {
      const preventDefault = vi.fn();
      at.keys({ code, ctrlKey, metaKey: false, altKey: false, preventDefault });
      return preventDefault.mock.calls.length > 0;
    };
    at.shown = true;
    for (const code of ['F11', 'Tab', 'Enter', 'Equal']) expect(taken(code), code).toBe(false);
    expect(taken('ArrowLeft', true)).toBe(false);
    expect(taken('ArrowLeft')).toBe(true);
    at.shown = false;
    expect(taken('F11')).toBe(false);
    expect(taken('ArrowLeft')).toBe(true);
  });
});
