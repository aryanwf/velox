import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { SaveNotice } from '../../src/core/ui';
import { titleScreen, type MenuHost } from '../../src/ui/screens';
import { Fake } from './page';

beforeEach(() => vi.stubGlobal('document', { activeElement: null, createElement: (tag: string) => new Fake(tag), createTextNode: () => ({}) }));
afterEach(() => void vi.unstubAllGlobals());

it('says on the title screen what happened to the saved game, and nothing when nothing did', () => {
  const view: { modes: []; saveNotice: SaveNotice | null } = { modes: [], saveNotice: null };
  const screen = titleScreen({ view, has: () => true, preferences: {} } as unknown as MenuHost, () => null, () => null, () => {});
  const line = (screen.el as unknown as Fake).all.find((e) => e.getAttribute('class') === 'save-line')!;
  screen.open();
  expect(line.textContent).toBe('');
  view.saveNotice = 'earlier';
  screen.open();
  expect(line.textContent).toBe('Your saved game could not be read, so an earlier copy of it was loaded. The damaged one is kept: Settings, Save game.');
});
