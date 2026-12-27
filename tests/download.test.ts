import { afterEach, expect, it, vi } from 'vitest';
import type { GameFile } from '../src/core/download';

afterEach(() => vi.unstubAllGlobals());

/** A page that has just been opened, with a server of `files` and a cache that stays between visits. */
async function open(files: Record<string, string>, cache: Map<string, Blob>, fail: Record<string, number> = {}, onLine = true) {
  vi.resetModules();
  const asked: string[] = [];
  vi.stubGlobal('location', { href: 'http://game.test/' });
  vi.stubGlobal('navigator', { onLine });
  vi.stubGlobal('caches', {
    open: async () => ({
      keys: async () => [...cache.keys()].map((url) => ({ url })),
      match: async (key: string) => new Response(cache.get(key)),
      put: async (key: string, response: Response) => void cache.set(key, await response.blob()),
      delete: async (key: string) => cache.delete(key),
    }),
  });
  vi.stubGlobal('fetch', async (url: string) => {
    asked.push(url);
    if ((fail[url] ?? 0) > 0) {
      fail[url]!--;
      throw new TypeError('Failed to fetch');
    }
    return new Response(files[url]);
  });
  return { ...(await import('../src/core/download')), asked };
}

const list = (files: Record<string, string>): GameFile[] => Object.entries(files).map(([url, text]) => [url, text.length, `${text}`]);
const quiet = { progress() {}, retrying() {} };

it('downloads once, then only what has changed, and throws old files away', async () => {
  const cache = new Map<string, Blob>();
  const first = { 'a.glb': 'aaaa', 'b.webp': 'bb' };
  const seen: [number, number][] = [];
  const one = await open(first, cache);
  await one.downloadFiles(list(first), { ...quiet, progress: (got, of) => seen.push([got, of]) });
  expect(one.asked.sort()).toEqual(['a.glb', 'b.webp']);
  expect(seen.at(-1)).toEqual([6, 6]);
  expect(one.fileUrl('a.glb')).toMatch(/^blob:/);
  expect(one.fileUrl('other.png')).toBe('other.png');

  const two = await open(first, cache);
  await two.downloadFiles(list(first), quiet);
  expect(two.asked).toEqual([]);

  const next = { 'a.glb': 'aaaa', 'b.webp': 'new' };
  const three = await open(next, cache);
  await three.downloadFiles(list(next), quiet);
  expect(three.asked).toEqual(['b.webp']);
  expect([...cache.keys()].sort()).toEqual(['http://game.test/a.glb?v=aaaa', 'http://game.test/b.webp?v=new']);
});

it('asks again after a failure', async () => {
  const files = { 'a.glb': 'aaaa' };
  const retrying = vi.fn();
  const page = await open(files, new Map(), { 'a.glb': 1 });
  await page.downloadFiles(list(files), { ...quiet, retrying });
  expect(page.asked).toEqual(['a.glb', 'a.glb']);
  expect(retrying).toHaveBeenCalledOnce();
});

it('says when the player is offline', async () => {
  const files = { 'a.glb': 'aaaa' };
  const page = await open(files, new Map(), { 'a.glb': 9 }, false);
  await expect(page.downloadFiles(list(files), quiet)).rejects.toThrow(page.OfflineError);
});
