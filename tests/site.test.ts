import { describe, expect, it } from 'vitest';
import { licenceFiles } from '../scripts/licences.mjs';
import { isMissingPart, touchOnly } from '../src/core/support';

const device = (...true_: string[]) => (query: string) => true_.includes(query);

describe('what a visitor to the website meets', () => {
  it('knows a phone from a computer, with or without a touch screen', () => {
    expect(touchOnly(device('(pointer: coarse)'))).toBe(true);
    expect(touchOnly(device('(pointer: coarse)', '(any-pointer: fine)'))).toBe(false);
    expect(touchOnly(device('(any-pointer: fine)'))).toBe(false);
  });

  it('knows a part of the code that did not arrive from other failures', () => {
    expect(isMissingPart(new TypeError('Failed to fetch dynamically imported module: https://x/assets/main-1.js'))).toBe(true);
    expect(isMissingPart(new TypeError('error loading dynamically imported module'))).toBe(true);
    expect(isMissingPart(new TypeError('Importing a module script failed.'))).toBe(true);
    expect(isMissingPart(new Error('Unable to preload CSS for /assets/a-1.css'))).toBe(true);
    expect(isMissingPart(new Error('Unexpected token in GLB'))).toBe(false);
  });

  it('finds every licence that has to come with the game, each under its own name', () => {
    const names = licenceFiles().map(([name]) => name);
    expect(names).toEqual(expect.arrayContaining(['three.js.txt', 'meshoptimizer.txt', 'ui-assets-OFL.txt', 'ui-assets-LICENSES.md', 'world-assets-LICENSES.md']));
    expect(new Set(names).size).toBe(names.length);
  });
});
