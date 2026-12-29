import { describe, expect, it } from 'vitest';
import { readOptions } from '../../src/benchmark/plan';
import { biggest, browserName, reportText, type Machine, type Measured, type SceneResult } from '../../src/benchmark/report';

const machine: Machine = {
  version: 'abc1234', chip: 'ANGLE (Some Maker, Some Chip)', browser: 'Chrome 141 on Windows', refresh: 60,
  window: [1536, 747], pixelRatio: 1.25, scene: [1920, 1080],
};
const measured: Measured = {
  seconds: 20, frames: 1200, fps: 59.94, low: 48.04, frame: { median: 16.68, p95: 19 }, cpu: { median: 5.21, p95: 6.8 },
  card: { frames: 1200, median: 12.3, p95: 14, passes: { scene: 5.1, mirror: 2, haze: 1.3, shadows: 0.9, bloom: 0.6, 'edge smoothing': 0.5, other: 0.2, 'snow spray': 0 } },
  calls: 412.4, triangles: 1_213_000,
};
const scene = (id: string, over: Partial<SceneResult> = {}): SceneResult => ({ id, problem: null, restarted: false, measured, ...over });

describe('the text a player copies', () => {
  const text = reportText(machine, readOptions('?benchmark'), [
    scene('city'),
    scene('snow', { measured: { ...measured, frame: { median: 30, p95: 40 }, card: null }, problem: 'cut short after 7.2 of 20 s', restarted: true }),
    scene('motorway', { measured: null, problem: 'the race varnmoor-sprint could not be started' }),
  ]);

  it('gives the drive from the driver\'s seat a line of its own, named, under the one from behind', () => {
    const seat = { problem: null, measured: { ...measured, calls: 500 } };
    const both = reportText(machine, readOptions('?benchmark'), [scene('city', { seat }), scene('snow')]).split('\n');
    const names = both.filter((line) => line.includes(' fps, ')).map((line) => line.slice(0, line.indexOf(':')));
    expect(names).toEqual(['City (rain, night)', 'City from the driver\'s seat (rain, night)', 'Snow (snowfall)']);
    expect(both.find((line) => line.startsWith('City from'))).toContain('| 500 draws');
    const missing = reportText(machine, readOptions('?benchmark'), [scene('city', { seat: { problem: 'not driven', measured: null } })]);
    expect(missing).toContain('City from the driver\'s seat (rain, night): not measured\n  note: not driven');
  });

  it('says what it was measured on', () => {
    expect(text.split('\n').slice(0, 4)).toEqual([
      'Velox benchmark, version abc1234',
      'Quality high, automatic resolution off, drawn at 1920x1080 (scene 1920x1080), window 1536x747 at 1.25x',
      'Chip: ANGLE (Some Maker, Some Chip)',
      'Chrome 141 on Windows, screen 60 Hz',
    ]);
    expect(text).not.toContain('NOT A STANDARD RUN');
  });

  it('gives each scene a line, with the biggest passes under it', () => {
    expect(text).toContain('City (rain, night): 59.9 fps, 1% low 48.0 | frame 16.7 / 19.0 ms | processor 5.2 / 6.8 ms | card 12.3 / 14.0 ms | 412 draws, 1.21 M triangles');
    expect(text).toContain('card by pass, ms: scene 5.10, mirror 2.00, haze 1.30, shadows 0.90, bloom 0.60, edge smoothing 0.50\n');
    expect(text).toContain('note: held back by the 60 Hz screen: compare processor and card time');
  });

  it('says what went wrong or is missing', () => {
    expect(text).toContain('card not offered by this browser | ');
    expect(text).toContain('note: cut short after 7.2 of 20 s; driven again because the tab was hidden');
    expect(text).toContain('Motorway (day): not measured\n  note: the race varnmoor-sprint could not be started');
  });

  it('says when the frames go in step with the screen, or few of them gave a card time', () => {
    const half: Measured = { ...measured, frame: { median: 33.3, p95: 34 }, card: { ...measured.card!, frames: 500 } };
    const tied = reportText(machine, readOptions('?benchmark'), [scene('city', { measured: half })]);
    expect(tied).toContain('note: card time from only 500 of 1200 frames; frames are tied to the refreshes of the 60 Hz screen, one every 2: compare processor and card time');
    const enough = reportText(machine, readOptions('?benchmark'), [scene('city', { measured: { ...half, card: { ...half.card!, frames: 600 } } })]);
    expect(enough).not.toContain('card time from only');
    expect(reportText({ ...machine, refresh: null }, readOptions('?benchmark'), [scene('city')])).not.toContain('note:');
  });

  it('says that a run was started over', () => {
    expect(text).not.toContain('started over');
    expect(reportText(machine, readOptions('?benchmark'), [scene('city')], true)).toContain('The run was started over');
  });

  it('marks a run that cannot be compared', () => {
    const other = reportText(machine, readOptions('?benchmark&size=320x180&seconds=3&quality=low'), [scene('city')]);
    expect(other).toContain('NOT A STANDARD RUN (320x180, 3 s measured after 6 s)');
    expect(other).toContain('Quality low, automatic resolution off, drawn at 320x180');
    expect(reportText(machine, readOptions('?benchmark&quality=ultra'), [])).not.toContain('NOT A STANDARD RUN');
  });

  it('says which options on trial were on', () => {
    expect(text).not.toContain('on trial');
    expect(reportText(machine, readOptions('?benchmark&trial=msaa2,probe2'), [scene('city')])).toContain('Options on trial were on, from the address: msaa2, probe2. This is not the game as it is.');
  });

  it('keeps the passes that cost something, biggest first', () => {
    expect(biggest({ a: 1, b: 3, c: 0.001, d: 2 }, 2)).toEqual([['b', 3], ['d', 2]]);
    expect(biggest({ c: 0.001 })).toEqual([]);
  });

  it('knows the browser and the system', () => {
    const windows = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)';
    expect(browserName(`${windows} AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36`)).toBe('Chrome 141 on Windows');
    expect(browserName(`${windows} AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36 Edg/141.0.0.0`)).toBe('Edge 141 on Windows');
    expect(browserName('Mozilla/5.0 (X11; Linux x86_64; rv:144.0) Gecko/20100101 Firefox/144.0')).toBe('Firefox 144 on Linux');
    expect(browserName('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15')).toBe('Safari 18.2 on macOS');
    expect(browserName('something else')).toBe('Unknown browser on unknown system');
  });
});
