import { afterEach, expect, it, vi } from 'vitest';

afterEach(() => vi.unstubAllGlobals());

/** A page that has just been opened: the module remembers nothing by itself. */
async function open() {
  vi.resetModules();
  return (await import('../src/core/progress')).loading;
}

it('takes a start as the first until its picture was there, for each build, map and quality', async () => {
  const saved = new Map<string, string>();
  vi.stubGlobal('localStorage', { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => void saved.set(k, v) });
  expect((await open()).isFirst('a', 'city high')).toBe(true);
  const second = await open();
  expect(second.isFirst('a', 'city high')).toBe(true);
  second.finished();
  expect((await open()).isFirst('a', 'city high')).toBe(false);
  const snow = await open();
  expect(snow.isFirst('a', 'snow high')).toBe(true);
  snow.finished();
  expect((await open()).isFirst('a', 'city high')).toBe(false);
  expect((await open()).isFirst('b', 'city high')).toBe(true);
});

it('starts without storage', async () => {
  const refuse = () => { throw new Error('denied'); };
  vi.stubGlobal('localStorage', { getItem: refuse, setItem: refuse });
  const loading = await open();
  expect(loading.isFirst('a', 'city high')).toBe(true);
  expect(() => loading.finished()).not.toThrow();
});

it('never moves the bar back', async () => {
  vi.stubGlobal('requestAnimationFrame', (f: () => void) => setTimeout(f, 0));
  const loading = await open();
  const shares: number[] = [];
  loading.listen((share) => shares.push(share));
  await loading.step('Building the road', 0.58);
  await loading.track(Promise.resolve());
  await loading.step('Ready', 1);
  expect(shares).toEqual([0.58, 1]);
});
