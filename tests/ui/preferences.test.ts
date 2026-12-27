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

  it('does not give a standard key to an action when the player uses it for another', () => {
    const p = defaultPreferences();
    // The camera had no function yet when C was given to the gears.
    p.keys.shiftUp = ['KeyC'];
    p.keys.camera = [];
    const loaded = parsePreferences(JSON.parse(JSON.stringify(p)));
    expect(loaded.keys.shiftUp).toEqual(['KeyC']);
    expect(loaded.keys.camera).toEqual([]);
    expect(loaded.keys.lookBack).toEqual(['KeyV']);
  });

  it('keeps the music choice, and takes preferences from before there was one', () => {
    const p = defaultPreferences();
    p.music = 'hoarfrost';
    expect(parsePreferences(JSON.parse(JSON.stringify(p))).music).toBe('hoarfrost');
    const old = JSON.parse(JSON.stringify(p));
    delete old.music;
    delete old.keys.nextTrack;
    expect(parsePreferences(old)).toEqual(defaultPreferences());
    expect(parsePreferences({ music: 'no such track' }).music).toBe('drive');
  });

  it('leaves the player his N', () => {
    const p = defaultPreferences();
    p.keys.handbrake = ['KeyN'];
    const old = JSON.parse(JSON.stringify(p));
    delete old.keys.nextTrack;
    expect(parsePreferences(old).keys.nextTrack).toEqual([]);
  });
});
