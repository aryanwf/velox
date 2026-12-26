import { describe, expect, it } from 'vitest';
import { defaultPreferences, parsePreferences } from '../../src/core/preferences';

describe('parsePreferences', () => {
  it('survives a save and load', () => {
    const p = defaultPreferences();
    p.units = 'mph';
    p.cameraShake = 0;
    p.keys.boost = ['KeyE'];
    p.pad.boost = 2;
    expect(parsePreferences(JSON.parse(JSON.stringify(p)))).toEqual(p);
  });

  it('repairs anything else', () => {
    expect(parsePreferences(null)).toEqual(defaultPreferences());
    const p = parsePreferences({ quality: 'best', cameraShake: 9, keys: { left: [], right: 'KeyD' }, pad: { boost: -1 } });
    expect(p).toEqual(defaultPreferences());
  });
});
