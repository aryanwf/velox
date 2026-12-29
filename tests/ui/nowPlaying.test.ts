import { describe, expect, it } from 'vitest';
import { defaultKeys } from '../../src/core/preferences';
import { Announcement, skipsTrack } from '../../src/ui/nowPlaying';

const press = (code: string, extra = {}) => ({ code, repeat: false, ctrlKey: false, metaKey: false, altKey: false, ...extra });

describe('the key for the next track', () => {
  it('is N, and leaves repeats and shortcuts alone', () => {
    const keys = defaultKeys().nextTrack;
    expect(skipsTrack(press('KeyN'), keys)).toBe(true);
    expect(skipsTrack(press('KeyM'), keys)).toBe(false);
    for (const extra of [{ repeat: true }, { ctrlKey: true }, { metaKey: true }, { altKey: true }]) expect(skipsTrack(press('KeyN', extra), keys)).toBe(false);
  });
});

describe('the name of the track', () => {
  const rain = { track: 'Sodium Rain', on: true };
  const bay = { track: 'Warm Bay', on: true };

  it('comes up for a moment when a race starts, and when the track changes in it', () => {
    const a = new Announcement();
    expect(a.shows(0, bay, false, true)).toBe(false);
    // The grid is a menu.
    expect(a.shows(1, rain, false, false)).toBe(false);
    expect(a.shows(2, rain, true, false)).toBe(true);
    expect(a.shows(5.9, rain, true, false)).toBe(true);
    expect(a.shows(6.1, rain, true, false)).toBe(false);
    // A pause is not a new race.
    expect(a.shows(7, rain, false, false)).toBe(false);
    expect(a.shows(8, rain, true, false)).toBe(false);
    expect(a.shows(9, bay, true, false)).toBe(true);
    // The next race announces its track again.
    a.shows(20, bay, false, true);
    expect(a.shows(30, bay, true, false)).toBe(true);
  });

  it('comes up after a skip in a menu too, and not while the music is off', () => {
    const a = new Announcement();
    a.skipped();
    expect(a.shows(0, bay, false, true)).toBe(true);
    expect(a.shows(1, { ...bay, on: false }, false, true)).toBe(false);
    a.skipped();
    expect(a.shows(10, { ...bay, on: false }, true, false)).toBe(false);
  });
});
