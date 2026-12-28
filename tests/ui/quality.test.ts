import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createAutoQuality } from '../../src/core/autoQuality';
import { defaultPreferences, type Preferences } from '../../src/core/preferences';
import { SHIPPED } from '../../src/core/ui';
import type { MenuHost } from '../../src/ui/screens';
import { resolutionText, settingsScreen } from '../../src/ui/settings';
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
function settings(preferences: Preferences, shown = { share: 1, sharpened: false }) {
  const auto = createAutoQuality(() => ({ chip: 'separate', name: 'NVIDIA GeForce MX450', width: 1920, height: 1080, touch: false }));
  const host = { preferences, view: { session: null, results: null }, actions: {}, has: () => false, changed() {}, capture() {} } as unknown as MenuHost;
  const screen = settingsScreen(host, SHIPPED, '', auto, shown);
  const el = screen.el as unknown as Fake;
  const find = (label: string) => el.all.find((e) => e.getAttribute('aria-label')?.startsWith(label))!;
  const line = find('Quality:');
  return {
    screen,
    resolution: find('Resolution:'),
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

it('offers Automatic or full resolution, and says what is drawn', () => {
  const preferences = defaultPreferences();
  const shown = { share: 0.75, sharpened: true };
  const { screen, resolution } = settings(preferences, shown);
  expect(resolution.getAttribute('aria-label')).toBe('Resolution: Automatic, 75 % per side, enlarged and sharpened');
  resolution.dispatchEvent(new CustomEvent('adjust', { detail: 1 }));
  expect(preferences.dynamicResolution).toBe(false);
  // The picture follows at its next frame.
  Object.assign(shown, { share: 1, sharpened: false });
  screen.update!(0, 0, { x: 0, y: 0 });
  expect(resolution.getAttribute('aria-label')).toBe('Resolution: Full');
  resolution.dispatchEvent(new CustomEvent('adjust', { detail: 1 }));
  expect(preferences.dynamicResolution).toBe(true);
});

it('names a lower level\'s own resolution, which is not sharpened', () => {
  expect(resolutionText({ share: 0.7, sharpened: false })).toBe('70 % per side at this quality');
  expect(resolutionText({ share: 1.2, sharpened: false })).toBe('Full');
  expect(resolutionText({ share: 0.56, sharpened: true })).toBe('56 % per side, enlarged and sharpened');
});
