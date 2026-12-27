import { describe, expect, it } from 'vitest';
import { MUSIC_TRACKS, type MusicTrackId } from '../../src/core/music';
import { Jukebox } from '../../src/game/audio/jukebox';
import { fittingTrack, Mood, readMoment, type Moment } from '../../src/game/audio/mood';
import { LAYERS } from '../../src/game/audio/score';
import { openSession } from './openSession';

const calm: Moment = { run: null, map: 'city', waiting: false, starting: false, kmh: 0, heat: 0, bust: 0, lastLap: false, combo: 0 };
const racing: Moment = { ...calm, run: 'race' };

/** The mood after some seconds of the same, as the names of the layers that play. */
function moods() {
  const mood = new Mood();
  return (moment: Moment, seconds = 1 / 60) => {
    for (let t = 0; t < seconds - 1e-9; t += 1 / 60) mood.update(moment, 1 / 60, false);
    return LAYERS.filter((_, i) => mood.levels[i]! > 0);
  };
}

describe('the track that fits', () => {
  it('follows the menus, the map and a chase', () => {
    expect(fittingTrack(calm)).toBe('warm-bay');
    expect(fittingTrack(racing)).toBe('sodium-rain');
    expect(fittingTrack({ ...racing, map: 'highway' })).toBe('fourth-lane');
    expect(fittingTrack({ ...racing, map: 'snow' })).toBe('hoarfrost');
    expect(fittingTrack({ ...racing, run: 'pursuit', map: 'snow' })).toBe('searchlight');
  });

  it('is read from what the game shows', () => {
    const { session, sim } = openSession('boulevard');
    const moment = { ...calm };
    readMoment(moment, sim, session.view);
    expect(moment.run).toBeNull();
    session.actions.enter!({ eventId: 'boulevard-pursuit', modeId: 'pursuit', trackId: 'boulevard', difficultyId: null, condition: null, time: null });
    readMoment(moment, sim, session.view);
    expect(moment).toMatchObject({ run: 'pursuit', waiting: false, starting: false });
    sim.mode = 'paused';
    readMoment(moment, sim, session.view);
    expect(moment.waiting).toBe(true);
    sim.mode = 'playing';
    session.actions.finish();
    readMoment(moment, sim, session.view);
    // The results keep the track of the race, calmly.
    expect(moment).toMatchObject({ run: 'pursuit', waiting: true });
  });
});

describe('the layers', () => {
  it('build up with speed and do not drop at once', () => {
    const at = moods();
    expect(at(racing)).toEqual(['pad', 'bass', 'keys', 'melody']);
    expect(at({ ...racing, kmh: 80 }, 1)).toEqual(['pad', 'bass', 'keys', 'melody', 'drums']);
    expect(at({ ...racing, kmh: 160 }, 1)).toEqual(['pad', 'bass', 'keys', 'melody', 'drums', 'beat']);
    // Speed that swings about a threshold changes nothing.
    for (let i = 0; i < 20; i++) expect(at({ ...racing, kmh: i % 2 ? 100 : 140 }, 0.5)).toContain('beat');
    expect(at({ ...racing, kmh: 30 }, 3)).toContain('beat');
    expect(at({ ...racing, kmh: 30 }, 2)).not.toContain('beat');
  });

  it('wait on the grid and open up at the start signal', () => {
    const at = moods();
    expect(at({ ...racing, starting: true }, 2)).toEqual(['pad', 'bass', 'keys']);
    expect(at(racing)).toContain('drums');
    expect(at(racing, 3)).toContain('drums');
    expect(at(racing, 8)).not.toContain('drums');
  });

  it('are calm in a pause at once, and back at once', () => {
    const at = moods();
    at({ ...racing, kmh: 200 }, 2);
    expect(at({ ...racing, kmh: 200, waiting: true })).toEqual(['pad', 'bass', 'keys']);
    expect(at({ ...racing, kmh: 200 })).toContain('beat');
  });

  it('tighten in a chase, near an arrest, on the last lap and in a long drift', () => {
    const mood = new Mood();
    const tension = (moment: Moment) => {
      for (let i = 0; i < 300; i++) mood.update(moment, 1 / 60, false);
      return mood.levels[LAYERS.indexOf('tension')]!;
    };
    expect(tension(racing)).toBe(0);
    const low = tension({ ...racing, run: 'pursuit', heat: 1 });
    const high = tension({ ...racing, run: 'pursuit', heat: 3 });
    expect(low).toBeGreaterThan(0);
    expect(high).toBeGreaterThan(low);
    expect(tension({ ...racing, run: 'pursuit', heat: 1, bust: 0.5 })).toBe(1);
    expect(tension({ ...racing, lastLap: true })).toBe(1);
    expect(tension({ ...racing, combo: 2 })).toBe(0);
    expect(tension({ ...racing, combo: 3 })).toBeGreaterThan(0);
    expect(tension(calm)).toBe(0);
  });
});

describe('the jukebox', () => {
  const ids = MUSIC_TRACKS.map((t) => t.id);

  it('plays what fits, and after a skip another one until something else would fit', () => {
    const box = new Jukebox(1);
    expect(box.play('drive', 'sodium-rain')).toBe('sodium-rain');
    expect(box.skip('drive', 'sodium-rain')).toBe('drive');
    expect(box.play('drive', 'sodium-rain')).toBe('fourth-lane');
    box.skip('drive', 'sodium-rain');
    expect(box.play('drive', 'sodium-rain')).toBe('hoarfrost');
    expect(box.played('drive', 'sodium-rain')).toBe('hoarfrost');
    expect(box.play('drive', 'searchlight')).toBe('searchlight');
    expect(box.play('drive', 'sodium-rain')).toBe('sodium-rain');
  });

  it('chooses the next of the list when a fixed track is skipped', () => {
    const box = new Jukebox(1);
    expect(box.play('searchlight', 'warm-bay')).toBe('searchlight');
    expect(box.played('searchlight', 'warm-bay')).toBe('searchlight');
    expect(box.skip('searchlight', 'warm-bay')).toBe('warm-bay');
    expect(box.play('warm-bay', 'sodium-rain')).toBe('warm-bay');
  });

  it('shuffles without the same track twice in a row, and goes through all of them', () => {
    const box = new Jukebox(5);
    box.play('drive', 'sodium-rain');
    // What is playing stays on when shuffle is chosen.
    expect(box.play('shuffle', 'warm-bay')).toBe('sodium-rain');
    const heard: MusicTrackId[] = ['sodium-rain'];
    for (let i = 0; i < 60; i++) {
      if (i % 3 === 0) box.skip('shuffle', 'warm-bay');
      else box.played('shuffle', 'warm-bay');
      heard.push(box.play('shuffle', 'warm-bay'));
    }
    heard.slice(1).forEach((track, i) => expect(track).not.toBe(heard[i]));
    expect([...heard.slice(0, 5)].sort()).toEqual([...ids].sort());
  });
});
