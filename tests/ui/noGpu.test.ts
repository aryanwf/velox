import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaultPreferences, isLightened, lightenForVisit, loadPreferences, parsePreferences, savePreferences } from '../../src/core/preferences';
import { loadSave } from '../../src/game/save';
import { readSaveFile, saveFiles } from '../../src/game/saveFile';
import { lacksChip } from '../../src/ui/noGpu';

const store = () => {
  const values = new Map<string, string>();
  return { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => void values.set(key, value) };
};

/** As a page just opened: what was answered before is only in the storage. */
async function page() {
  vi.resetModules();
  return import('../../src/core/noGpu');
}

afterEach(() => vi.unstubAllGlobals());

describe('going on without a graphics chip', () => {
  it('asks once a visit, and again on the next one', async () => {
    vi.stubGlobal('sessionStorage', store());
    const ask = vi.fn(async () => {});
    const first = await page();
    await first.passNoGpu(ask);
    expect(first.wentOn).toBe(true);
    // A change of map loads the page again.
    const second = await page();
    await second.passNoGpu(ask);
    expect(second.wentOn).toBe(true);
    expect(ask).toHaveBeenCalledTimes(1);
    vi.stubGlobal('sessionStorage', store());
    await (await page()).passNoGpu(ask);
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it('lets a script through without asking, and leaves its settings', async () => {
    const session = store();
    session.setItem('nsr-no-gpu', 'script');
    vi.stubGlobal('sessionStorage', session);
    const ask = vi.fn(async () => {});
    const visit = await page();
    await visit.passNoGpu(ask);
    expect(ask).not.toHaveBeenCalled();
    expect(visit.wentOn).toBe(false);
  });

  it('asks on a browser that keeps nothing', async () => {
    vi.stubGlobal('sessionStorage', undefined);
    const ask = vi.fn(async () => {});
    const visit = await page();
    await visit.passNoGpu(ask);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(visit.wentOn).toBe(true);
  });

  it('does not go on before the player says so', async () => {
    vi.stubGlobal('sessionStorage', store());
    let done = false;
    void (await page()).passNoGpu(() => new Promise(() => {})).then(() => (done = true));
    await Promise.resolve();
    expect(done).toBe(false);
  });
});

describe('the lightest picture for one visit', () => {
  const saved = () => JSON.parse(localStorage.getItem('nsr-preferences')!) as Record<string, unknown>;

  it('is used and never saved', () => {
    vi.stubGlobal('localStorage', store());
    const own = { ...defaultPreferences(), dynamicResolution: false };
    savePreferences(own);
    const live = loadPreferences();
    lightenForVisit(live);
    expect([live.quality, live.dynamicResolution]).toEqual(['low', true]);
    live.units = 'mph';
    savePreferences(live);
    expect(saved()).toMatchObject({ quality: 'high', dynamicResolution: false, units: 'mph' });
    // A save file brought in during the visit is written as it is.
    savePreferences({ ...defaultPreferences(), quality: 'medium' });
    expect(saved()['quality']).toBe('medium');
  });

  it('gives way to a quality picked during the visit', () => {
    vi.stubGlobal('localStorage', store());
    const live = defaultPreferences();
    lightenForVisit(live);
    live.quality = 'medium';
    live.qualityChosen = true;
    savePreferences(live);
    expect(saved()).toMatchObject({ quality: 'medium', qualityChosen: true, dynamicResolution: true });
  });

  it('stays out of save files', () => {
    vi.stubGlobal('localStorage', store());
    const live = defaultPreferences();
    lightenForVisit(live);
    expect(isLightened(live)).toBe(true);
    const file = readSaveFile(saveFiles(loadSave(), live).exportSave());
    expect(typeof file === 'string' ? file : file.preferences).toMatchObject({ quality: 'high', qualityChosen: false });
  });

  it('leaves a quality the player has picked, also one from before it was noted', () => {
    const live = parsePreferences({ quality: 'ultra', dynamicResolution: false });
    lightenForVisit(live);
    expect([live.quality, live.dynamicResolution]).toEqual(['ultra', false]);
    expect(parsePreferences({ quality: 'high' }).qualityChosen).toBe(false);
    expect(parsePreferences({ quality: 'high', qualityChosen: true }).qualityChosen).toBe(true);
  });
});

describe('a browser without WebGL 2', () => {
  it('is told of the missing chip only when that is the likely reason', () => {
    expect(lacksChip(true, null)).toBe(true);
    expect(lacksChip(true, 'Google SwiftShader')).toBe(true);
    expect(lacksChip(true, 'ANGLE (NVIDIA, NVIDIA GeForce GT 220 Direct3D11 vs_5_0 ps_5_0, D3D11)')).toBe(false);
    expect(lacksChip(true, 'WebKit WebGL')).toBe(false);
    expect(lacksChip(false, null)).toBe(false);
  });
});
