import { KEY_ACTIONS, PAD_ACTIONS, type KeyAction, type KeyBindings, type PadAction, type PadBindings } from '../core/preferences';

/**
 * Puts a key on an action. A key does one thing only: whoever had it gets the key that was replaced,
 * or loses its spare. No action in use ever ends up without a key: the one that would is returned, and nothing changes.
 * `unused` are the actions that do nothing yet; they simply lose the key, and so do the frame rate and the next track,
 * which the settings and the pause menu offer as well.
 */
export function bindKey(keys: KeyBindings, action: KeyAction, slot: 0 | 1, code: string, unused: readonly KeyAction[] = []): KeyAction | null {
  const mine = keys[action];
  if (mine[slot] === code) return null;
  const replaced = mine[slot];
  // The same key in the other slot: swap the two.
  if (mine.includes(code)) {
    mine.reverse();
    return null;
  }
  for (const other of KEY_ACTIONS) {
    const at = keys[other].indexOf(code);
    if (at < 0) continue;
    if (replaced !== undefined && !unused.includes(other)) keys[other][at] = replaced;
    else if (keys[other].length > 1 || unused.includes(other) || other === 'frameRate' || other === 'nextTrack') keys[other].splice(at, 1);
    else return other;
  }
  mine[Math.min(slot, mine.length)] = code;
  return null;
}

export function clearSpareKey(keys: KeyBindings, action: KeyAction): void {
  keys[action].length = 1;
}

export function bindButton(pad: PadBindings, action: PadAction, button: number): void {
  for (const other of PAD_ACTIONS) if (other !== action && pad[other] === button) pad[other] = pad[action];
  pad[action] = button;
}
