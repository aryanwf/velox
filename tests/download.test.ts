import { afterEach, expect, it, vi } from 'vitest';
import type { GameFile } from '../src/core/download';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

type Trouble = 'full' | 'none' | 'drop' | 'stall' | 'short';

/**
 * A page that has just been opened, with a server of `files` and a cache that stays between visits. `fail` says how often
 * a file fails before it arrives; `trouble` what else is wrong: no room to keep files, no cache at all, or a first answer
 * that breaks off, never ends or is too short.
 */
async function open(files: Record<string, string>, cache: Map<string, Blob>, fail: Record<string, number> = {}, onLine = true, trouble?: Trouble) {
  vi.resetModules();
  const asked: string[] = [];
  vi.stubGlobal('location', { href: 'http://game.test/' });
  vi.stubGlobal('navigator', { onLine });
  vi.stubGlobal('caches', {
    open: async () => {
      if (trouble === 'none') throw new Error('SecurityError');
      return {
        keys: async () => [...cache.keys()].map((url) => ({ url })),
        match: async (key: string) => new Response(cache.get(key)),
        put: async (key: string, response: Response) => {
          if (trouble === 'full') throw new Error('QuotaExceededError');
          cache.set(key, await response.blob());
        },
        delete: async (key: string) => cache.delete(key),
      };
    },
  });
  vi.stubGlobal('fetch', async (url: string, init: { signal: AbortSignal }) => {
    asked.push(url);
    if ((fail[url] ?? 0) > 0) {
      fail[url]!--;
      throw new TypeError('Failed to fetch');
    }
    const first = asked.filter((u) => u === url).length === 1;
    if (!first || !(trouble === 'drop' || trouble === 'stall' || trouble === 'short')) return new Response(files[url]);
    const half = new TextEncoder().encode(files[url]!.slice(0, 2));
    return new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(half);
          if (trouble === 'short') controller.close();
          if (trouble === 'drop') setTimeout(() => controller.error(new TypeError('network error')), 0);
          init.signal.addEventListener('abort', () => controller.error(new Error('aborted')));
        },
      }),
    );
  });
  return { ...(await import('../src/core/download')), asked };
}

const list = (files: Record<string, string>): GameFile[] => Object.entries(files).map(([url, text]) => [url, text.length, `${text}`]);
const quiet = { progress() {}, retrying() {}, notKept() {} };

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

it('downloads again what was kept in part', async () => {
  const files = { 'a.glb': 'aaaa' };
  const cache = new Map([['http://game.test/a.glb?v=aaaa', new Blob(['aa'])]]);
  const page = await open(files, cache);
  await page.downloadFiles(list(files), quiet);
  expect(page.asked).toEqual(['a.glb']);
  expect(await [...cache.values()][0]!.text()).toBe('aaaa');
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

it.each(['drop', 'short'] as const)('asks again for a file whose download is interrupted (%s), and keeps only the whole one', async (trouble) => {
  const files = { 'a.glb': 'aaaa' };
  const cache = new Map<string, Blob>();
  const page = await open(files, cache, {}, true, trouble);
  const retrying = vi.fn();
  const seen: number[] = [];
  await page.downloadFiles(list(files), { progress: (got) => seen.push(got), retrying, notKept() {} });
  expect(retrying).toHaveBeenCalledOnce();
  expect(seen).toEqual([...seen].sort((a, b) => a - b));
  expect(await [...cache.values()][0]!.text()).toBe('aaaa');
});

it('gives up on a download that stands still and asks again', async () => {
  vi.useFakeTimers();
  const files = { 'a.glb': 'aaaa' };
  const page = await open(files, new Map(), {}, true, 'stall');
  const done = page.downloadFiles(list(files), quiet);
  await vi.advanceTimersByTimeAsync(19_000);
  expect(page.asked).toHaveLength(1);
  await vi.advanceTimersByTimeAsync(3_000);
  await done;
  expect(page.asked).toHaveLength(2);
});

it('says after several tries that a file did not arrive', async () => {
  vi.useFakeTimers();
  const files = { 'a.glb': 'aaaa' };
  const page = await open(files, new Map(), { 'a.glb': 9 });
  const failed = expect(page.downloadFiles(list(files), quiet)).rejects.toMatchObject({ name: 'DownloadError', kept: true });
  await vi.advanceTimersByTimeAsync(20_000);
  await failed;
  expect(page.asked).toHaveLength(4);
});

it.each(['full', 'none'] as const)('starts all the same when the files cannot be kept (%s)', async (trouble) => {
  const files = { 'a.glb': 'aaaa' };
  const page = await open(files, new Map(), {}, true, trouble);
  const notKept = vi.fn();
  await page.downloadFiles(list(files), { ...quiet, notKept });
  expect(page.fileUrl('a.glb')).toMatch(/^blob:/);
  expect(notKept).toHaveBeenCalled();
});

it('clears out old files before it needs their room', async () => {
  const cache = new Map([['http://game.test/a.glb?v=old', new Blob(['old'])]]);
  const files = { 'a.glb': 'aaaa' };
  const page = await open(files, cache, { 'a.glb': 9 }, false);
  await expect(page.downloadFiles(list(files), quiet)).rejects.toThrow(page.OfflineError);
  expect(cache.size).toBe(0);
});
