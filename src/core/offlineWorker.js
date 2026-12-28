// The copy of the page and its code that opens the game without a connection. The build writes this file out as sw.js and
// fills in ID and FILES (vite.config.ts). The network is always asked first, as if there were no worker: the copy
// answers only when no answer comes at all. The graphics are not its business (download.ts keeps them).

const ID = '__ID__';
/** Address and SHA-256 of every file of the copy. The page itself is './'. */
const FILES = __FILES__;

const PREFIX = 'nsr-shell-';
/** Holds under 'newest' the build the player has run last, and every build seen. Written here and by src/core/offline.ts. */
const STATE = `${PREFIX}state`;
const COPY = `${PREFIX}${ID}`;
const PAGE = new URL('./', self.location.href);
const WANTED = new Map(FILES.map(([path, hash]) => [new URL(path, PAGE).href, hash]));

self.addEventListener('install', (event) => event.waitUntil(keep()));

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((names) => Promise.all(
    names.filter((name) => name.startsWith(PREFIX) && name !== COPY && name !== STATE).map((name) => caches.delete(name)),
  )));
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (request.mode === 'navigate') {
    const isGame = url.origin === PAGE.origin && (url.pathname === PAGE.pathname || url.pathname === `${PAGE.pathname}index.html`);
    if (isGame && !url.searchParams.has('benchmark')) event.respondWith(page(event));
  } else if (url.href !== PAGE.href && WANTED.has(url.href)) {
    // The name of such a file says what is in it, so any page that asks for it gets the right one.
    event.respondWith(fetch(request).catch((error) => kept(url.href, error)));
  }
});

/** All of the files, each as this build made it, or none. */
async function keep() {
  const cache = await caches.open(COPY);
  try {
    await Promise.all([...WANTED].map(async ([url, hash]) => cache.put(url, await verified(url, hash))));
    // The worker of another build may have removed it meanwhile.
    if (!(await complete())) throw new Error('The copy is not complete');
  } catch (error) {
    await caches.delete(COPY);
    throw error;
  }
  // Nothing to wait for: with a connection, old and new worker do the same.
  await self.skipWaiting();
}

/** The file from the server, if its bytes are those of this build: not an error page, nor that of another release. */
async function verified(url, hash) {
  // A second time past the browser's own memory, which may hold something else.
  for (const cache of [url === PAGE.href ? 'no-cache' : 'default', 'reload']) {
    const response = await fetch(url, { cache });
    if (response.status !== 200 || response.redirected) continue;
    const bytes = await response.arrayBuffer();
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    if (Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('') !== hash) continue;
    // The bytes are unpacked by now.
    const headers = new Headers(response.headers);
    headers.delete('Content-Encoding');
    headers.delete('Content-Length');
    return new Response(bytes, { headers });
  }
  throw new Error(`${url} is not the file of this build`);
}

/** The game's page from the network, whatever it answers. The copy only if nothing answers and nothing newer has run. */
async function page(event) {
  let response;
  try {
    response = await fetch(event.request);
  } catch (error) {
    // An older game must not get at what a newer one has saved.
    if ((await newest()) !== ID || !(await complete())) throw error;
    return kept(PAGE.href, error);
  }
  // 'force-cache' is Back, Forward or a restored tab: the page may come out of the browser's memory.
  if (response.ok) event.waitUntil(note(response.clone(), event.request.cache === 'force-cache'));
  return response;
}

async function newest() {
  if (!(await caches.has(STATE))) return null;
  return (await (await caches.open(STATE)).match('newest'))?.text() ?? null;
}

/** Writes down which build has just arrived, before its code has run. A page without a name is never matched. */
async function note(response, remembered) {
  let text;
  try {
    text = await response.text();
  } catch {
    return;
  }
  const build = /<meta name="velox-build" content="([^"]*)"/.exec(text)?.[1] ?? '';
  try {
    const state = await caches.open(STATE);
    // A remembered page may be an old one and says nothing about what the server gives. It counts only if its build has
    // never been here, so that it must be new.
    if (remembered && build && (!(await state.match('newest')) || (await state.match(`build-${build}`)))) return;
    await state.put(`build-${build}`, new Response());
    await state.put('newest', new Response(build));
  } catch {
    // Better no copy than the wrong one.
    await caches.delete(STATE);
  }
}

async function complete() {
  return (await caches.has(COPY)) && (await (await caches.open(COPY)).keys()).length === WANTED.size;
}

async function kept(url, error) {
  const response = (await caches.has(COPY)) ? await (await caches.open(COPY)).match(url, { ignoreVary: true }) : undefined;
  if (!response) throw error;
  return response;
}
