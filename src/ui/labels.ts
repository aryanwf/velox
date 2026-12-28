import type { QualityName } from '../core/config';
import type { CameraView, KeyBindings, PadBindings } from '../core/preferences';

export const QUALITY_NAMES: Readonly<Record<QualityName, string>> = { low: 'Low', medium: 'Medium', high: 'High', ultra: 'Ultra' };

export const VIEW_NAMES: Readonly<Record<CameraView, string>> = { chase: 'Behind the car', far: 'Further back', cockpit: 'Cockpit', hood: 'Hood', bumper: 'Bumper' };

const KEYS: Readonly<Record<string, string>> = {
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Escape: 'Esc', Space: 'Space', Enter: 'Enter',
  ShiftLeft: 'Shift', ShiftRight: 'Right Shift', ControlLeft: 'Ctrl', ControlRight: 'Right Ctrl', AltLeft: 'Alt', AltRight: 'Right Alt',
  Backspace: 'Backspace', Tab: 'Tab', CapsLock: 'Caps Lock',
};
const XBOX = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'Left stick press', 'Right stick press', 'Up', 'Down', 'Left', 'Right', 'Guide'];
const PLAYSTATION = ['Cross', 'Circle', 'Square', 'Triangle', 'L1', 'R1', 'L2', 'R2', 'Create', 'Options', 'L3', 'R3', 'Up', 'Down', 'Left', 'Right', 'PS'];

type LayoutMap = { get(code: string): string | undefined };
let layout: LayoutMap | null = null;
// On an AZERTY keyboard the key at KeyW reads Z.
void (navigator as { keyboard?: { getLayoutMap?(): Promise<LayoutMap> } }).keyboard?.getLayoutMap?.().then(
  (map) => (layout = map),
  () => {},
);

export function keyLabel(code: string): string {
  return KEYS[code] ?? layout?.get(code)?.toUpperCase() ?? code.replace(/^(Key|Digit)/, '').replace(/^Numpad/, 'Num ');
}

export function padLabel(button: number): string {
  const id = [...navigator.getGamepads()].find((p) => p?.connected)?.id ?? '';
  return (/054c|dualshock|dualsense|playstation/i.test(id) ? PLAYSTATION : XBOX)[button] ?? `Button ${button}`;
}

/** One row of the driving hint: what to press, and what it does. */
export function drivingHints(keys: KeyBindings, pad: PadBindings, onPad: boolean): readonly (readonly [readonly string[], string])[] {
  const key = (action: keyof KeyBindings) => keyLabel(keys[action][0]!);
  return onPad
    ? [
        [['Left stick'], 'Steer'],
        [[padLabel(pad.throttle)], 'Accelerate'],
        [[padLabel(pad.brake)], 'Brake'],
        [[padLabel(pad.handbrake)], 'Handbrake'],
        [[padLabel(pad.recover)], 'Reset car'],
      ]
    : [
        [[key('left'), key('right')], 'Steer'],
        [[key('throttle')], 'Accelerate'],
        [[key('brake')], 'Brake'],
        [[key('handbrake')], 'Handbrake'],
        [[key('recover')], 'Reset car'],
      ];
}

/** For whoever has just switched to changing gear by hand. */
export function gearHints(keys: KeyBindings, pad: PadBindings, onPad: boolean): readonly (readonly [readonly string[], string])[] {
  const label = (action: 'shiftUp' | 'shiftDown') => (onPad ? padLabel(pad[action]) : keyLabel(keys[action][0]!));
  return [
    [[label('shiftUp')], 'Shift up when the gear lights up'],
    [[label('shiftDown')], 'Shift down'],
  ];
}

/** Looking around, on the first drive. Both actions may be without a key, when the player uses it for something else. */
export function viewHints(keys: KeyBindings, pad: PadBindings, onPad: boolean): readonly (readonly [readonly string[], string])[] {
  const row = (action: 'camera' | 'lookBack', text: string): (readonly [readonly string[], string])[] => {
    const code = keys[action][0];
    return onPad ? [[[padLabel(pad[action])], text]] : code ? [[[keyLabel(code)], text]] : [];
  };
  return [...row('camera', 'Change camera'), ...row('lookBack', 'Look back'), [[onPad ? 'Right stick' : 'Drag'], 'Look around']];
}
