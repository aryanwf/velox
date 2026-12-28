import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { keepOffline, noteBuild } from '../src/core/offline';

const BASE = 'https://game.test/';
const source = (name: string) => readFileSync(new URL(`../src/core/${name}`, import.meta.url), 'utf8');

/** Cache Storage, kept between workers and pages as a browser does. */
class Store {
  readonly all = new Map<string, Map<string, Response>>();
  full = false;
  private url = (key: string | Request) => new URL(typeof key === 'string' ? key : key.url, BASE).href;
  async has(name: string) {
    return this.all.has(name);
  }
  async open(name: string) {
    const entries = this.all.get(name) ?? this.all.set(name, new Map()).get(name)!;
    return {
      match: async (key: string) => entries.get(this.url(key))?.clone(),
      put: async (key: string, response: Response) => {
        if (this.full) throw new Error('QuotaExceededError');
        entries.set(this.url(key), response);
      },
      keys: async () => [...entries.keys()],
    };
  }
  async keys() {
    return [...this.all.keys()];
  }
  async delete(name: string) {
    return this.all.delete(name);
  }
}

const page = (build: string) => `<head><meta name="velox-build" content="${build}" /></head>`;

/** The server of one release: what it answers for each address. `down` answers nothing at all. */
interface Site {
  files: Record<string, string>;
  down?: boolean;
  status?: number;
}
const release = (build: string): Site => ({ files: { [BASE]: page(build), [`${BASE}assets/main-${build}.js`]: `code ${build}`, [`${BASE}assets/map-${build}.js`]: `map ${build}` } });

/** sw.js of that release, as vite.config.ts writes it, running. */
function worker(build: string, store: Store, site: () => Site) {
  const files = Object.entries(release(build).files).map(([url, text]) => [url === BASE ? './' : url.slice(BASE.length), createHash('sha256').update(text).digest('hex')]);
  const code = source('offlineWorker.js').replace("'__ID__'", `'${build}'`).replace('__FILES__', JSON.stringify(files));
  const handlers = new Map<string, (event: unknown) => void>();
  const asked: [string, string | undefined][] = [];
  const self = { location: { href: `${BASE}sw.js` }, skipped: false, skipWaiting: async () => void (self.skipped = true), addEventListener: (type: string, handler: (event: unknown) => void) => handlers.set(type, handler) };
  const fetch = async (input: string | { url: string }, init?: { cache: string }) => {
    const url = typeof input === 'string' ? input : input.url;
    asked.push([url, init?.cache]);
    const { files: served, down, status } = site();
    if (down) throw new TypeError('Failed to fetch');
    const text = served[url.split('?')[0]!];
    return new Response(text ?? 'not here', { status: status ?? (text === undefined ? 404 : 200) });
  };
  new Function('self', 'caches', 'fetch', code)(self, store, fetch);

  const run = async (type: 'install' | 'activate') => {
    let done: Promise<unknown> = Promise.resolve();
    handlers.get(type)!({ waitUntil: (promise: Promise<unknown>) => (done = promise) });
    await done;
  };
  /** Null when the worker leaves the request to the browser. */
  const get = async (path: string, mode = 'cors', method = 'GET', cache = 'default') => {
    let answer: Promise<Response> | null = null;
    const waiting: Promise<unknown>[] = [];
    handlers.get('fetch')!({ request: { url: new URL(path, BASE).href, mode, method, cache }, respondWith: (promise: Promise<Response>) => (answer = promise), waitUntil: (promise: Promise<unknown>) => waiting.push(promise) });
    if (!answer) return null;
    const response = await (answer as Promise<Response>);
    await Promise.all(waiting);
    return response;
  };
  /** `back` as Back, Forward or a restored tab ask. */
  return { self, asked, run, get, open: (path = './') => get(path, 'navigate'), back: (path = './') => get(path, 'navigate', 'GET', 'force-cache') };
}

async function installed(build: string, store: Store, site: () => Site) {
  const made = worker(build, store, site);
  await made.run('install');
  await made.run('activate');
  return made;
}

const text = async (response: Promise<Response | null>) => (await response)!.text();
/** The page of this build runs: what boot.ts then writes. `type` is how the browser got there. */
async function ran(store: Store, build: string, type = 'navigate') {
  vi.stubGlobal('caches', store);
  vi.stubGlobal('location', { href: BASE });
  vi.stubGlobal('document', { querySelector: () => (build ? { content: build } : null) });
  vi.stubGlobal('performance', { getEntriesByType: () => [{ type }] });
  await noteBuild();
  vi.unstubAllGlobals();
}

describe('the worker that keeps a copy', () => {
  it('keeps every file of its build, or nothing', async () => {
    const store = new Store();
    const good = worker('a', store, () => release('a'));
    await good.run('install');
    expect((await (await store.open('nsr-shell-a')).keys()).length).toBe(3);
    expect(good.self.skipped).toBe(true);

    const tampered = release('b');
    tampered.files[`${BASE}assets/map-b.js`] = '<html>Log in to this network</html>';
    const missing = release('b');
    delete missing.files[`${BASE}assets/map-b.js`];
    for (const site of [tampered, missing, { ...release('b'), down: true }, release('a')]) {
      const bad = worker('b', store, () => site);
      await expect(bad.run('install')).rejects.toThrow();
      expect(bad.self.skipped).toBe(false);
      expect(store.all.has('nsr-shell-b')).toBe(false);
    }
    expect(store.all.has('nsr-shell-a')).toBe(true);
  });

  it('asks the network first, and passes on whatever it answers', async () => {
    const store = new Store();
    let site = release('a');
    const a = await installed('a', store, () => site);
    await ran(store, 'a');
    site = release('b');
    expect(await text(a.open())).toBe(page('b'));
    site = { ...release('a'), status: 503 };
    expect((await a.open())!.status).toBe(503);
    expect((await a.get('assets/main-a.js'))!.status).toBe(503);
  });

  it('answers from the copy when nothing else does', async () => {
    const store = new Store();
    let site = release('a');
    const a = await installed('a', store, () => site);
    await ran(store, 'a');
    site = { ...site, down: true };
    for (const path of ['./', './?track=whitepine', './?room=ABCDEF', 'index.html']) expect(await text(a.open(path))).toBe(page('a'));
    expect(await text(a.get('assets/map-a.js'))).toBe('map a');
  });

  it('leaves everything else to the browser', async () => {
    const store = new Store();
    const a = await installed('a', store, () => release('a'));
    for (const path of ['./?benchmark', 'room/ABCDEF', 'licences.txt', 'sw.js', 'no-such-page', 'https://elsewhere.test/']) expect(await a.open(path)).toBeNull();
    for (const path of ['room/ABCDEF', 'assets/h7-1234.glb', 'assets/main-a.js?v=1', './', 'sw.js', 'https://elsewhere.test/assets/main-a.js']) expect(await a.get(path)).toBeNull();
    expect(await a.get('assets/main-a.js', 'cors', 'POST')).toBeNull();
    expect(await a.get('./', 'navigate', 'POST')).toBeNull();
  });

  it('never offers a build older than one that has run', async () => {
    const store = new Store();
    let site = release('a');
    const a = await installed('a', store, () => site);
    const offline = () => ((site = { ...site, down: true }), a.open());
    // Nothing known of what has run.
    await expect(offline()).rejects.toThrow();

    // A newer page arrives: stale at once, before any of its code has run or been kept.
    site = release('b');
    await a.open();
    await expect(offline()).rejects.toThrow();

    // The server goes back to the earlier release.
    site = release('a');
    await a.open();
    expect(await text(offline())).toBe(page('a'));

    // A page without a name, as of a release from before the copy.
    site = { files: { [BASE]: '<head></head>' } };
    await a.open();
    await expect(offline()).rejects.toThrow();

    // A page that the worker did not see, as after a reload that goes past it.
    await ran(store, 'b');
    await expect(offline()).rejects.toThrow();
  });

  it('is not misled by an old page out of the browser\'s memory', async () => {
    const store = new Store();
    let site = release('a');
    const a = await installed('a', store, () => site);
    await a.open();
    await ran(store, 'a');
    site = release('b');
    await a.open();
    await ran(store, 'b');
    // Back: the browser shows release a again, whether or not there is a connection.
    site = release('a');
    await a.back();
    await ran(store, 'a', 'back_forward');
    site = { ...site, down: true };
    await expect(a.open()).rejects.toThrow();
  });

  it('notes a remembered page that it has never seen, as after the browser has forgotten and asked again', async () => {
    for (const seenBy of ['worker', 'page']) {
      const store = new Store();
      let site = release('a');
      const a = await installed('a', store, () => site);
      await a.open();
      await ran(store, 'a');
      site = release('b');
      if (seenBy === 'worker') await a.back();
      else await ran(store, 'b', 'back_forward');
      site = { ...site, down: true };
      await expect(a.open()).rejects.toThrow();
    }
  });

  it('offers nothing after a page without a name has run, even one that it did not see', async () => {
    const store = new Store();
    let site = release('a');
    const a = await installed('a', store, () => site);
    await ran(store, 'a');
    await ran(store, '');
    site = { ...site, down: true };
    await expect(a.open()).rejects.toThrow();
    // Nor does Back to the old page bring the copy back.
    await ran(store, 'a', 'back_forward');
    await expect(a.open()).rejects.toThrow();
  });

  it('offers nothing when it cannot write down what has arrived', async () => {
    const store = new Store();
    let site = release('a');
    const a = await installed('a', store, () => site);
    await ran(store, 'a');
    store.full = true;
    site = release('b');
    await a.open();
    await expect(((site = { ...site, down: true }), a.open())).rejects.toThrow();
  });

  it('offers nothing when a part of the copy has gone', async () => {
    const store = new Store();
    let site = release('a');
    const a = await installed('a', store, () => site);
    await ran(store, 'a');
    store.all.get('nsr-shell-a')!.delete(`${BASE}assets/map-a.js`);
    site = { ...site, down: true };
    await expect(a.open()).rejects.toThrow();
  });

  it('throws away the copies of other builds, and nothing else', async () => {
    const store = new Store();
    await installed('a', store, () => release('a'));
    await ran(store, 'a');
    await store.open('nsr-files');
    await store.open('nsr-benchmark-pictures');
    await installed('b', store, () => release('b'));
    expect([...store.all.keys()].sort()).toEqual(['nsr-benchmark-pictures', 'nsr-files', 'nsr-shell-b', 'nsr-shell-state']);
  });
});

it('switched off, the worker removes the copies and itself, and answers nothing', async () => {
  const store = new Store();
  for (const name of ['nsr-shell-a', 'nsr-shell-state', 'nsr-files']) await store.open(name);
  const handlers = new Map<string, (event: unknown) => void>();
  let gone = false;
  const self = { skipWaiting: () => {}, registration: { unregister: async () => (gone = true) }, addEventListener: (type: string, handler: (event: unknown) => void) => handlers.set(type, handler) };
  new Function('self', 'caches', source('offlineRemoval.js'))(self, store);
  let done: Promise<unknown> = Promise.resolve();
  handlers.get('install')!({});
  handlers.get('activate')!({ waitUntil: (promise: Promise<unknown>) => (done = promise) });
  await done;
  expect([...store.all.keys()]).toEqual(['nsr-files']);
  expect(gone).toBe(true);
  expect(handlers.has('fetch')).toBe(false);
});

describe('the page', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('writes down which build runs, or takes the note away when it cannot', async () => {
    const store = new Store();
    vi.stubGlobal('caches', store);
    vi.stubGlobal('document', { querySelector: () => ({ content: 'b' }) });
    vi.stubGlobal('location', { href: BASE });
    await noteBuild();
    expect(await (await (await store.open('nsr-shell-state')).match('newest'))!.text()).toBe('b');
    store.full = true;
    await noteBuild();
    expect(store.all.has('nsr-shell-state')).toBe(false);
    vi.stubGlobal('caches', undefined);
    await expect(noteBuild()).resolves.toBeUndefined();
  });

  it('registers the worker, or removes it and the copies when switched off', async () => {
    const store = new Store();
    for (const name of ['nsr-shell-a', 'nsr-files']) await store.open(name);
    const registered: string[] = [];
    let looked = 0;
    const removed: string[] = [];
    const registration = (scope: string) => ({ scope, unregister: async () => removed.push(scope) });
    vi.stubGlobal('caches', store);
    vi.stubGlobal('location', { href: `${BASE}?track=whitepine` });
    vi.stubGlobal('navigator', { serviceWorker: { register: async (url: string) => (registered.push(url), { update: async () => looked++ }), getRegistrations: async () => [registration(BASE), registration(`${BASE}other/`)] } });
    await keepOffline(true);
    expect(registered).toEqual(['./sw.js']);
    expect(looked).toBe(1);
    await keepOffline(false);
    expect(removed).toEqual([BASE]);
    expect([...store.all.keys()]).toEqual(['nsr-files']);
  });

  it('goes on where there are no service workers', async () => {
    vi.stubGlobal('navigator', {});
    await expect(keepOffline(true)).resolves.toBeUndefined();
    await expect(keepOffline(false)).resolves.toBeUndefined();
  });
});
