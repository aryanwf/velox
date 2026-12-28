import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createAutoQuality } from '../../src/core/autoQuality';
import { defaultPreferences, type Preferences } from '../../src/core/preferences';
import { SHIPPED } from '../../src/core/ui';
import type { MenuHost } from '../../src/ui/screens';
import { settingsScreen } from '../../src/ui/settings';
import { Fake } from './page';

beforeEach(() => {
  const stored = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => void stored.set(key, value) });
  vi.stubGlobal('HTMLElement', Fake);
  vi.stubGlobal('navigator', { getGamepads: () => [] });
  vi.stubGlobal('document', Object.assign(new EventTarget(), { activeElement: null, createElement: (tag: string) => new Fake(tag), createTextNode: () => ({}) }));
});
afterEach(() => void vi.unstubAllGlobals());

/** The settings of a game that runs at the quality in `preferences`, on a made-up computer with a weak card. */
function settings(preferences: Preferences) {
  const auto = createAutoQuality(() => ({ chip: 'separate', name: 'NVIDIA GeForce MX450', width: 1920, height: 1080, touch: false }));
  const host = { preferences, view: { session: null, results: null }, actions: {}, has: () => false, changed() {}, capture() {} } as unknown as MenuHost;
  const el = settingsScreen(host, SHIPPED, '', auto).el as unknown as Fake;
  const line = el.all.find((e) => e.getAttribute('aria-label')?.startsWith('Quality:'))!;
  return {
    said: () => line.getAttribute('aria-label'),
    step: (by: 1 | -1) => line.dispatchEvent(new CustomEvent('adjust', { detail: by })),
    reload: el.all.find((e) => e.tag === 'button' && e.all.some((c) => c.textContent === 'Reload with this quality'))!,
  };
}

it('shows Automatic with the level it picked, and lets the player choose instead', () => {
  const preferences = Object.assign(defaultPreferences(), { qualityAuto: true, quality: 'medium' as const });
  const { said, step, reload } = settings(preferences);
  expect(said()).toBe('Quality: Automatic, Medium');
  step(1);
  expect(said()).toBe('Quality: Low');
  expect(preferences).toMatchObject({ qualityAuto: false, qualityChosen: true, quality: 'low' });
  expect(reload.hidden).toBe(false);
  step(-1);
  expect(preferences).toMatchObject({ qualityAuto: true, qualityChosen: false, quality: 'medium' });
  // The level that the game runs at already: nothing to reload for.
  expect(reload.hidden).toBe(true);
});

it('leaves an existing player on what they had until they choose Automatic', () => {
  const preferences = defaultPreferences();
  const { said, step, reload } = settings(preferences);
  expect(said()).toBe('Quality: High');
  expect(preferences.qualityAuto).toBe(false);
  step(1);
  expect(said()).toBe('Quality: Ultra');
  step(1);
  expect(said()).toBe('Quality: Automatic, Medium');
  expect(reload.hidden).toBe(false);
});
