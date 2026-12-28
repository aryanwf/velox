import { beforeEach, describe, expect, it, vi } from 'vitest';
import { autoLevel, createAutoQuality, isNewPlayer, sharpFor, type AutoLevel, type Device } from '../src/core/autoQuality';
import { lightenForVisit, loadPreferences, parsePreferences, savePreferences, toSave } from '../src/core/preferences';
import { SlowDriveWatch, type DrivePhase } from '../src/core/slowDrive';
import { parseSave, SAVE_VERSION } from '../src/game/save';
import { readSaveFile, saveFiles, writeSaveFile } from '../src/game/saveFile';
import { chipKind, chipName } from '../src/ui/chipKind';

let stored: Map<string, string>;
beforeEach(() => {
  stored = new Map();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
    removeItem: (key: string) => void stored.delete(key),
  });
});

/** A made-up computer with a common screen around the chip of this renderer name. */
const device = (renderer: string, more: Partial<Device> = {}): Device => ({
  chip: chipKind(renderer), name: chipName(renderer), memory: 8, cores: 8, width: 1920, height: 1080, touch: false, ...more,
});
const d3d = (vendor: string, chip: string) => `ANGLE (${vendor}, ${chip} Direct3D11 vs_5_0 ps_5_0, D3D11)`;
const nvidia = (chip: string) => d3d('NVIDIA', `NVIDIA GeForce ${chip}`);
const amd = (chip: string) => d3d('AMD', `AMD Radeon ${chip}`);
const intel = (chip: string) => d3d('Intel', `Intel(R) ${chip}`);
const apple = (chip: string) => `ANGLE (Apple, ANGLE Metal Renderer: Apple ${chip}, Unspecified Version)`;
const BIG = { width: 2560, height: 1440 };

describe('the level picked for a device', () => {
  const EXPECTED: Readonly<Record<AutoLevel, readonly string[]>> = {
    high: [
      nvidia('RTX 4090'), nvidia('RTX 4070 Laptop GPU'), nvidia('RTX 3060'), nvidia('RTX 2060'), nvidia('RTX 4050 Laptop GPU'),
      // Mid-range cards, the 4 GB laptop class among them.
      nvidia('RTX 3050 Laptop GPU'), nvidia('RTX 2050'), nvidia('GTX 1650'), nvidia('GTX 1660 Ti'), nvidia('GTX 1060'), nvidia('GTX 1080 Ti'),
      amd('RX 5500M'), amd('RX 6400'), amd('RX 6500 XT'), amd('RX 6600'), amd('RX 7600S'), amd('RX 7900 XTX'), amd('RX 9070 XT'),
      intel('Arc(TM) A770 Graphics'), intel('Arc(TM) B580 Graphics'),
      apple('M1 Pro'), apple('M3 Max'), apple('M2 Ultra'),
    ],
    medium: [
      nvidia('MX450'), nvidia('GTX 1050 Ti'), nvidia('GTX 980'), nvidia('GT 1030'), amd('RX 580 Series'), amd('RX 480'),
      amd('RX Vega'), amd('R9 390 Series'), intel('Arc(TM) A370M Graphics'), d3d('NVIDIA', 'NVIDIA Quadro P2000'),
      amd('780M Graphics'), amd('890M Graphics'), d3d('AMD', 'AMD Radeon(TM) 8060S Graphics'), intel('Arc(TM) Graphics'), intel('Arc(TM) 140V GPU (16GB)'),
      apple('M1'), apple('M4'), 'Apple GPU',
      // Hidden or unknown, and a browser's rounded name.
      'WebKit WebGL', '', 'Mozilla', d3d('Qualcomm', 'Qualcomm(R) Adreno(TM) X1-85 GPU'), `${nvidia('GTX 980')}, or similar`,
      'Generic Renderer, or similar',
    ],
    low: [
      intel('UHD Graphics 620'), intel('Iris(R) Xe Graphics'), 'ANGLE (Intel, Mesa Intel(R) Xe Graphics (TGL GT2), OpenGL 4.6)', intel('HD Graphics 520'), d3d('AMD', 'AMD Radeon(TM) Graphics'), d3d('AMD', 'AMD Radeon(TM) Vega 8 Graphics'),
      amd('610M'), amd('760M Graphics'), `${intel('HD Graphics 400')}, or similar`, `${amd('780M Graphics')}, or similar`,
      'Google SwiftShader', 'llvmpipe (LLVM 15.0.7, 256 bits)',
    ],
  };

  for (const [level, renderers] of Object.entries(EXPECTED)) {
    it.each(renderers)(`is ${level} for %s`, (renderer) => expect(autoLevel(device(renderer))).toBe(level));
  }

  it('is one level lower on a very large screen, unless the card is top class', () => {
    expect(autoLevel(device(nvidia('RTX 4060'), BIG))).toBe('medium');
    expect(autoLevel(device(nvidia('GTX 1650'), BIG))).toBe('medium');
    expect(autoLevel(device(nvidia('MX450'), BIG))).toBe('low');
    expect(autoLevel(device(amd('780M Graphics'), BIG))).toBe('low');
    expect(autoLevel(device(apple('M2 Pro'), BIG))).toBe('medium');
    for (const top of [nvidia('RTX 4070'), nvidia('RTX 5090'), amd('RX 6800 XT'), amd('RX 9070'), apple('M4 Max')]) {
      expect(autoLevel(device(top, { width: 3840, height: 2160 }))).toBe('high');
    }
    expect(autoLevel(device(nvidia('RTX 4060'), { width: 1920, height: 1200 }))).toBe('high');
    expect(autoLevel(device(nvidia('RTX 4060'), { width: 3440, height: 1440 }))).toBe('medium');
  });

  it('is not lowered for a very large screen when the browser does not say which chip it is', () => {
    const unnamed = [
      'WebKit WebGL', '', 'Apple GPU', d3d('Qualcomm', 'Qualcomm(R) Adreno(TM) X1-85 GPU'), `${nvidia('GTX 980')}, or similar`, 'Generic Renderer, or similar',
    ];
    for (const renderer of unnamed) {
      expect(autoLevel(device(renderer, BIG)), renderer).toBe('medium');
      expect(autoLevel(device(renderer, { ...BIG, cores: 2 })), renderer).toBe('low');
    }
  });

  it('is held down by little memory or few processor cores', () => {
    const card = nvidia('RTX 4070');
    expect(autoLevel(device(card, { memory: 2 }))).toBe('low');
    expect(autoLevel(device(card, { cores: 2 }))).toBe('low');
    expect(autoLevel(device(card, { memory: 4 }))).toBe('medium');
    expect(autoLevel(device(card, { cores: 4 }))).toBe('medium');
    expect(autoLevel(device(intel('UHD Graphics 620'), { cores: 4 }))).toBe('low');
    // Not every browser says.
    expect(autoLevel(device(card, { memory: undefined, cores: undefined }))).toBe('high');
  });

  it('is low on a phone or tablet', () => {
    expect(autoLevel(device(apple('M2'), { touch: true }))).toBe('low');
    expect(autoLevel(device(nvidia('RTX 4070'), { touch: true }))).toBe('low');
  });
});

describe('who is drawn at 75 % and sharpened', () => {
  const FULL = [
    nvidia('RTX 4090'), nvidia('RTX 4070 Laptop GPU'), nvidia('RTX 4050 Laptop GPU'), nvidia('RTX 3060'), nvidia('RTX 2060'), nvidia('GTX 1080 Ti'),
    // Names that begin like those of the entry-level workstation and laptop cards, and the desktop RX 5600.
    d3d('NVIDIA', 'NVIDIA RTX A5000'), d3d('NVIDIA', 'NVIDIA RTX A4500'), d3d('NVIDIA', 'NVIDIA RTX A5500 Laptop GPU'),
    d3d('NVIDIA', 'NVIDIA RTX 5000 Ada Generation Laptop GPU'), d3d('NVIDIA', 'NVIDIA RTX 2000 Ada Generation Laptop GPU'),
    amd('RX 5600'), amd('RX 5600 XT'),
    amd('RX 5700 XT'), amd('RX 6600'), amd('RX 7600S'), amd('RX 9070 XT'), intel('Arc(TM) B580 Graphics'), apple('M1 Pro'), apple('M3 Max'),
  ];
  const SHARP = [
    // Mid-range cards that start on high all the same.
    nvidia('GTX 1650'), nvidia('GTX 1660 Ti'), nvidia('GTX 1060'), nvidia('GTX 1070'), nvidia('RTX 2050'), nvidia('RTX 3050 Laptop GPU'),
    nvidia('RTX 3050 Ti Laptop GPU'), amd('RX 5500M'), amd('RX 5600M'), amd('RX 6400'), amd('RX 6500M'),
    d3d('NVIDIA', 'NVIDIA RTX A500 Laptop GPU'), d3d('NVIDIA', 'NVIDIA RTX A1000 6GB Laptop GPU'), d3d('NVIDIA', 'NVIDIA RTX A2000'),
    d3d('NVIDIA', 'NVIDIA RTX 500 Ada Generation Laptop GPU'), d3d('NVIDIA', 'NVIDIA RTX 1000 Ada Generation Laptop GPU'),
    // Whatever the chip does not put on high.
    nvidia('MX450'), nvidia('GTX 1050 Ti'), amd('RX 580 Series'), amd('780M Graphics'), intel('UHD Graphics 620'), intel('Iris(R) Xe Graphics'),
    apple('M1'), apple('M4'), 'Apple GPU', 'WebKit WebGL', '', `${nvidia('GTX 980')}, or similar`, 'Google SwiftShader',
  ];

  it.each(FULL)('does not take in %s', (renderer) => expect(sharpFor(device(renderer))).toBe(false));
  it.each(SHARP)('takes in %s', (renderer) => expect(sharpFor(device(renderer))).toBe(true));

  it('takes in phones, little memory and few cores', () => {
    const card = nvidia('RTX 4070');
    for (const more of [{ touch: true }, { memory: 4 }, { cores: 4 }, { cores: 2 }]) expect(sharpFor(device(card, more)), JSON.stringify(more)).toBe(true);
    expect(sharpFor(device(card, { memory: undefined, cores: undefined }))).toBe(false);
  });

  it('leaves a strong card alone that is a level lower only for a very large screen', () => {
    const big = device(nvidia('RTX 4060'), BIG);
    expect(autoLevel(big)).toBe('medium');
    expect(sharpFor(big)).toBe(false);
  });

  it('takes in a device that slow driving has lowered, on later visits too', () => {
    const strong = () => device(nvidia('RTX 4060'));
    const auto = createAutoQuality(strong);
    auto.level();
    expect(auto.sharp()).toBe(false);
    auto.lower('high');
    expect(auto.sharp()).toBe(true);
    expect(createAutoQuality(strong).takeNews('medium')).toBe(true);
    expect(createAutoQuality(strong).sharp()).toBe(true);
    // A level kept from before this was noted, with the player not yet told.
    stored.set('nsr-auto-quality', JSON.stringify({ [chipName(nvidia('RTX 4060'))]: { level: 'medium', news: true } }));
    expect(createAutoQuality(strong).sharp()).toBe(true);
  });
});

describe('the level that is kept', () => {
  const CARD = nvidia('RTX 3060');
  const BUILT_IN = intel('UHD Graphics 620');

  it('is picked once for each chip and then stays', () => {
    expect(createAutoQuality(() => device(CARD)).level()).toBe('high');
    // A later visit with the window on a bigger screen.
    expect(createAutoQuality(() => device(CARD, BIG)).level()).toBe('high');
    expect(createAutoQuality(() => device(BUILT_IN)).level()).toBe('low');
    expect(createAutoQuality(() => device(CARD)).level()).toBe('high');
  });

  it('is only ever lowered, by one step, and the player is told once when that applies', () => {
    const auto = createAutoQuality(() => device(CARD));
    auto.level();
    expect(auto.takeNews('high')).toBe(false);
    auto.lower('high');
    auto.lower('high');
    expect(auto.level()).toBe('medium');
    // Not yet: the game still runs at the old level.
    expect(auto.takeNews('high')).toBe(false);
    const next = createAutoQuality(() => device(CARD));
    expect(next.takeNews('medium')).toBe(true);
    expect(next.takeNews('medium')).toBe(false);
    expect(createAutoQuality(() => device(CARD)).level()).toBe('medium');
    // Never back up, and never below low.
    next.lower('ultra');
    expect(next.level()).toBe('medium');
    next.lower('medium');
    next.lower('low');
    expect(next.level()).toBe('low');
    expect(createAutoQuality(() => device(BUILT_IN)).level()).toBe('low');
  });

  it('outlasts an update of the Linux driver', () => {
    const linux = (driver: string) => `ANGLE (AMD, AMD Radeon RX 6700 XT (${driver}), OpenGL 4.6)`;
    for (const [before, after] of [
      ['radeonsi, navi22, LLVM 17.0.6, DRM 3.54, 6.8.0-45-generic', 'radeonsi, navi22, LLVM 19.1.1, DRM 3.59, 6.11.0-9-generic'],
      ['NAVI22, DRM 3.40.0, 5.11.0-27-generic, LLVM 12.0.0', 'navi22, LLVM 15.0.7, DRM 3.49, 6.2.0-20-generic'],
    ] as const) {
      stored.clear();
      createAutoQuality(() => device(linux(before))).lower('high');
      expect(createAutoQuality(() => device(linux(after))).level()).toBe('medium');
    }
  });

  it('is picked again where nothing can be stored', () => {
    vi.stubGlobal('localStorage', { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } });
    const auto = createAutoQuality(() => device(CARD));
    expect(auto.level()).toBe('high');
    auto.lower('high');
    expect(auto.level()).toBe('high');
    expect(isNewPlayer()).toBe(true);
  });
});

describe('who is a new player', () => {
  it('has left nothing in this browser', () => {
    expect(isNewPlayer()).toBe(true);
    for (const key of ['nsr-preferences', 'nsr-save', 'nsr-starts', 'nsr-muted', 'nsr-chip-notice', 'nsr-backup']) {
      stored.clear();
      stored.set(key, '{}');
      expect(isNewPlayer(), key).toBe(false);
    }
  });

  it('leaves an existing player as they were', () => {
    for (const [saved, quality] of [[{ version: 2 }, 'high'], [{ version: 2, quality: 'ultra', qualityChosen: true }, 'ultra'], [{ version: 2, quality: 'low' }, 'low']] as const) {
      expect(parsePreferences(saved)).toMatchObject({ quality, qualityAuto: false, qualityChosen: quality !== 'high' });
    }
  });
});

describe('automatic quality in the preferences', () => {
  /** As main.ts has them in a new player's game on a card that was lowered to medium. */
  const automatic = () => Object.assign(loadPreferences(), { qualityAuto: true, quality: 'medium' as const });

  it('keeps the choice and not the level', () => {
    savePreferences(automatic());
    expect(loadPreferences()).toMatchObject({ qualityAuto: true, qualityChosen: false, quality: 'high' });
  });

  it('carries no level from one device to another in a save file', () => {
    const text = writeSaveFile(parseSave({ version: SAVE_VERSION }), toSave(automatic()));
    expect(text).not.toContain('medium');
    const read = readSaveFile(text);
    expect(typeof read === 'string' ? read : read.preferences).toMatchObject({ qualityAuto: true, quality: 'high' });
  });

  /** A file as saved before there was an automatic quality. */
  const oldFile = (chosen: object) => {
    const file = JSON.parse(writeSaveFile(parseSave({ version: SAVE_VERSION }), parsePreferences({})));
    delete file.preferences.qualityAuto;
    Object.assign(file.preferences, chosen);
    return JSON.stringify(file);
  };
  const load = (text: string) => saveFiles(parseSave({ version: SAVE_VERSION }), loadPreferences()).importSave(text);

  it('stays on when an older save file holds no chosen quality', () => {
    savePreferences(automatic());
    expect(load(oldFile({}))).toBe(true);
    expect(loadPreferences()).toMatchObject({ qualityAuto: true, qualityChosen: false, quality: 'high' });
  });

  it('gives way to a quality chosen in an older save file, or to a newer file without it', () => {
    savePreferences(automatic());
    expect(load(oldFile({ quality: 'low', qualityChosen: true }))).toBe(true);
    expect(loadPreferences()).toMatchObject({ qualityAuto: false, quality: 'low' });
    savePreferences(automatic());
    expect(load(writeSaveFile(parseSave({ version: SAVE_VERSION }), parsePreferences({})))).toBe(true);
    expect(loadPreferences().qualityAuto).toBe(false);
  });

  it('is not turned on for an existing player by an older save file', () => {
    savePreferences(loadPreferences());
    expect(load(oldFile({}))).toBe(true);
    expect(loadPreferences()).toMatchObject({ qualityAuto: false, quality: 'high' });
  });

  it('stays on, and the frame rate display as it is, when a file from before both is loaded', () => {
    savePreferences(Object.assign(automatic(), { frameRate: 'long' as const }));
    const file = JSON.parse(oldFile({ frameRate: 'off' }));
    delete file.preferences.frameRateByDefault;
    expect(load(JSON.stringify(file))).toBe(true);
    expect(loadPreferences()).toMatchObject({ qualityAuto: true, quality: 'high', frameRate: 'long' });
  });

  it('keeps a level that the player chose', () => {
    savePreferences(Object.assign(loadPreferences(), { qualityAuto: false, qualityChosen: true, quality: 'ultra' }));
    expect(loadPreferences()).toMatchObject({ qualityAuto: false, qualityChosen: true, quality: 'ultra' });
  });

  it('gives way to the light picture of a visit without a graphics chip', () => {
    const preferences = automatic();
    lightenForVisit(preferences);
    expect(preferences.quality).toBe('low');
    expect(toSave(preferences)).toMatchObject({ qualityAuto: true, quality: 'high' });
  });
});

describe('the watch for slow driving', () => {
  let lowered: number;
  let watch: SlowDriveWatch;
  beforeEach(() => {
    lowered = 0;
    watch = new SlowDriveWatch(() => lowered++);
  });

  /** Frames of `ms` each, and how many of them were left undrawn. */
  const run = (phase: DrivePhase, seconds: number, ms: number): number => {
    let left = 0;
    for (let t = 0; t < seconds * 1000; t += ms) if (watch.frame(ms, phase)) left++;
    return left;
  };
  /** A pause screen on which the frames come `ms` apart once no picture is drawn. */
  const pause = (ms: number, frames = 120): number => {
    let left = 0;
    let skipping = false;
    for (let i = 0; i < frames; i++) {
      skipping = watch.frame(skipping ? ms : 30, 'menu');
      if (skipping) left++;
    }
    return left;
  };

  it('lowers once when driving was slow and the screen runs fast without the drawing', () => {
    expect(run('driving', 60, 30)).toBe(0);
    expect(lowered).toBe(0);
    const left = pause(16.7);
    expect(left).toBeGreaterThanOrEqual(20);
    expect(left).toBeLessThanOrEqual(30);
    expect(lowered).toBe(1);
    run('driving', 60, 40);
    expect(pause(16.7)).toBe(0);
    expect(lowered).toBe(1);
  });

  it('leaves a screen that is held at a low rate alone', () => {
    for (let i = 0; i < 2; i++) {
      run('driving', 60, 33.3);
      expect(pause(33.3)).toBeGreaterThan(0);
    }
    expect(lowered).toBe(0);
  });

  it('looks only twice in a page load when the look confirms nothing', () => {
    for (let i = 0; i < 2; i++) {
      run('driving', 60, 33.3);
      expect(pause(33.3)).toBeGreaterThan(0);
    }
    for (let i = 0; i < 3; i++) {
      run('driving', 60, 33.3);
      expect(pause(33.3)).toBe(0);
    }
    // Not even a screen that would now confirm it.
    run('driving', 60, 30);
    expect(pause(16.7)).toBe(0);
    expect(lowered).toBe(0);
  });

  it('does nothing for smooth driving, or a slow stretch in less than half of it', () => {
    run('driving', 90, 16.7);
    expect(pause(16.7)).toBe(0);
    run('driving', 40, 30);
    run('driving', 60, 16.7);
    expect(pause(16.7)).toBe(0);
    expect(lowered).toBe(0);
  });

  it('wants 45 seconds of driving, however many pauses lie between', () => {
    run('driving', 30, 30);
    expect(pause(16.7)).toBe(0);
    // Neither the pause, a menu, a replay nor a hidden tab counts.
    run('menu', 100, 40);
    run('other', 100, 40);
    for (let i = 0; i < 100; i++) watch.frame(5000, 'driving');
    expect(pause(16.7)).toBe(0);
    run('driving', 25, 30);
    expect(pause(16.7)).toBeGreaterThan(0);
    expect(lowered).toBe(1);
  });

  it('leaves out the first seconds of every run', () => {
    for (let i = 0; i < 10; i++) {
      watch.restart();
      run('driving', 9, 30);
    }
    // Ten runs of nine seconds are only forty seconds of driving.
    expect(pause(16.7)).toBe(0);
  });

  it('gives up a look that is cut short, and looks again at the next pause', () => {
    run('driving', 60, 30);
    expect(pause(16.7, 40)).toBeGreaterThan(0);
    expect(watch.frame(16.7, 'driving')).toBe(false);
    expect(lowered).toBe(0);
    pause(16.7);
    expect(lowered).toBe(1);
  });

  it('counts a look that is cut short towards the two', () => {
    run('driving', 60, 30);
    pause(16.7, 40);
    watch.interrupt();
    pause(16.7, 40);
    watch.interrupt();
    expect(pause(16.7)).toBe(0);
    expect(lowered).toBe(0);
  });
});
