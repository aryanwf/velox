import { expect, test } from 'vitest';
import { defaultKeys, defaultPad } from '../../src/core/preferences';
import { viewHints } from '../../src/ui/labels';

test('the hints for the view leave out an action without a key', () => {
  const keys = { ...defaultKeys(), camera: [] };
  expect(viewHints(keys, defaultPad(), false).map(([, text]) => text)).toEqual(['Look back', 'Look around']);
  expect(viewHints(defaultKeys(), defaultPad(), false)[0]).toEqual([['C'], 'Change camera']);
});
