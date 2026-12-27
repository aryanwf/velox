import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaultPreferences } from '../../src/core/preferences';
import { Input } from '../../src/game/controls';

function open(buttons: { value: number }[] | null = null) {
  vi.stubGlobal('navigator', { getGamepads: () => (buttons ? [{ connected: true, mapping: 'standard', axes: [0, 0], buttons }] : []) });
  const target = new EventTarget();
  const preferences = defaultPreferences();
  const input = new Input(target as Window, preferences);
  const key = (type: 'keydown' | 'keyup', code: string) => target.dispatchEvent(Object.assign(new Event(type), { code }));
  return { input, key, preferences };
}

afterEach(() => void vi.unstubAllGlobals());

describe('Input', () => {
  it.each(['shiftUp', 'shiftDown', 'recover'] as const)('keeps a short press until the next step has read it: %s', (action) => {
    const { input, key, preferences } = open();
    const code = preferences.keys[action][0]!;
    key('keydown', code);
    key('keyup', code);
    expect(input.controls[action]).toBe(true);
    input.read();
    expect(input.controls[action]).toBe(false);
  });

  it('goes on as long as a key is held, and forgets presses when the window loses the keyboard', () => {
    const { input, key } = open();
    key('keydown', 'KeyQ');
    input.read();
    expect(input.controls.shiftDown).toBe(true);
    key('keyup', 'KeyQ');
    expect(input.controls.shiftDown).toBe(false);
    key('keydown', 'KeyQ');
    key('blur' as 'keyup', '');
    expect(input.controls.shiftDown).toBe(false);
  });

  it('hears the camera key while a button of the menus has the focus, and nothing else', () => {
    const { input, preferences } = open();
    const target = new EventTarget();
    const other = new Input(target as Window, preferences);
    const press = (code: string) => {
      const event = Object.assign(new Event('keydown'), { code });
      Object.defineProperty(event, 'target', { value: { closest: (what: string) => (what === 'button' ? {} : null) } });
      target.dispatchEvent(event);
    };
    press('KeyC');
    press('KeyQ');
    expect(other.took('camera')).toBe(true);
    expect(other.took('camera')).toBe(false);
    expect(other.controls.shiftDown).toBe(false);
    expect(input.took('camera')).toBe(false);
  });

  it('does the same for a button of the gamepad seen in one frame only', () => {
    const buttons = Array.from({ length: 17 }, () => ({ value: 0 }));
    const { input, preferences } = open(buttons);
    const button = buttons[preferences.pad.shiftDown]!;
    button.value = 1;
    input.poll();
    button.value = 0;
    input.poll();
    expect(input.controls.shiftDown).toBe(true);
    input.read();
    expect(input.controls.shiftDown).toBe(false);
  });
});
