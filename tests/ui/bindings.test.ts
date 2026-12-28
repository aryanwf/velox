import { expect, test } from 'vitest';
import { defaultKeys, defaultPad, KEY_ACTIONS } from '../../src/core/preferences';
import { bindButton, bindKey, clearSpareKey } from '../../src/ui/bindings';

test('a key does one thing, and no action is left without one', () => {
  const keys = defaultKeys();
  bindKey(keys, 'handbrake', 0, 'KeyE');
  expect(keys.handbrake).toEqual(['KeyE']);
  expect(keys.shiftUp).toEqual(['Space']);

  bindKey(keys, 'handbrake', 1, 'KeyW');
  expect(keys.handbrake).toEqual(['KeyE', 'KeyW']);
  expect(keys.throttle).toEqual(['ArrowUp']);

  // The only key of another action cannot be taken as a spare: nothing could be given back.
  expect(bindKey(keys, 'recover', 1, 'KeyC')).toBe('camera');
  expect(keys.recover).toEqual(['KeyR']);
  expect(keys.camera).toEqual(['KeyC']);

  const all = KEY_ACTIONS.flatMap((a) => keys[a]);
  expect(new Set(all).size).toBe(all.length);
  expect(KEY_ACTIONS.every((a) => keys[a].length > 0)).toBe(true);

  clearSpareKey(keys, 'handbrake');
  expect(keys.handbrake).toEqual(['KeyE']);
});

test('the key for the next track is given up, as skipping is in the pause menu too', () => {
  const keys = defaultKeys();
  expect(bindKey(keys, 'handbrake', 1, 'KeyN')).toBeNull();
  expect(keys.handbrake).toEqual(['Space', 'KeyN']);
  expect(keys.nextTrack).toEqual([]);
});

test('gamepad buttons swap', () => {
  const pad = defaultPad();
  const [a, b] = [pad.handbrake, pad.rewind];
  bindButton(pad, 'handbrake', b);
  expect([pad.handbrake, pad.rewind]).toEqual([b, a]);
});
