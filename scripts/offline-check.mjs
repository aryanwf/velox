// npm run offline:check: the copy that opens without a connection (src/core/offlineWorker.js), in Chrome, against a
// server of its own on one address. It builds two releases and one with the copy switched off, puts them there in turn,
// and takes "no connection" literally: the server stops listening. Takes about a quarter of an hour.
// With NSR_SOFTWARE=1 nothing is drawn, on a small window: what is kept and what starts holds, how it looks is not seen.
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { chromium } from 'playwright';
import { build } from 'vite';
import { answerNoGpu, BROWSER, SOFTWARE } from './browser.mjs';

let failures = 0;
function check(label, ok, detail = '') {
  if (!ok) failures++;
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${label}${detail && `  (${detail})`}`);
}

const work = await mkdtemp(join(tmpdir(), 'nsr-offline-'));

// Two releases that differ in one line of code, one with the copy switched off, and one from before there was a copy.
const releases = { a: join(work, 'a'), b: join(work, 'b'), off: join(work, 'off'), before: join(work, 'before') };
for (const [name, wanted, commit] of [['a', 'on', 'aaaaaaa'], ['b', 'on', 'bbbbbbb'], ['off', 'off', 'ccccccc']]) {
  process.env.VELOX_OFFLINE = wanted;
  await build({ logLevel: 'error', define: { __VELOX_COMMIT__: JSON.stringify(commit) }, build: { outDir: releases[name], emptyOutDir: true } });
}
await cp(releases.a, releases.before, { recursive: true });
await rm(join(releases.before, 'sw.js'));
await writeFile(join(releases.before, 'index.html'), (await readFile(join(releases.a, 'index.html'), 'utf8')).replace(/<meta name="velox-build"[^>]*>/, ''));

const buildOf = async (folder) => /name="velox-build" content="([^"]*)"/.exec(await readFile(join(folder, 'index.html'), 'utf8'))?.[1] ?? null;
const A = await buildOf(releases.a);
const B = await buildOf(releases.b);
const filesOf = async (folder) => JSON.parse(/const FILES = (\[.*\]);/.exec(await readFile(join(folder, 'sw.js'), 'utf8'))[1]).map(([path]) => path);
/** A part of the game that the city does not load, so that only the making of the copy asks for it. */
const snowOrHighway = async (folder) => `/${(await filesOf(folder)).find((path) => /assets\/highway-.*\.js$/.test(path))}`;

/** What the server has on it, and what is wrong with it. */
const site = { folder: releases.a, faults: new Map(), log: [] };
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.webp': 'image/webp', '.glb': 'model/gltf-binary', '.txt': 'text/plain; charset=utf-8' };

/** The headers that public/_headers asks Cloudflare Pages to send. */
async function headersFor(path) {
  const headers = { 'Cache-Control': 'public, max-age=0, must-revalidate', Vary: 'Origin' };
  let applies = false;
  for (const line of (await readFile(join(site.folder, '_headers'), 'utf8')).split('\n')) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    if (!/^\s/.test(line)) applies = line.endsWith('*') ? path.startsWith(line.slice(0, -1)) : path === line.trim();
    else if (applies) headers[line.slice(0, line.indexOf(':')).trim()] = line.slice(line.indexOf(':') + 1).trim();
  }
  return headers;
}

const server = createServer(async (request, response) => {
  const path = new URL(request.url, 'http://x').pathname;
  site.log.push({ path, at: Date.now() });
  const fault = site.faults.get(path);
  if (fault) return response.writeHead(fault.status, { 'Content-Type': fault.type ?? 'text/plain', 'Cache-Control': 'no-store' }).end(fault.body);
  if (path.startsWith('/room/')) return response.writeHead(426, { 'Content-Type': 'text/plain' }).end('WebSocket only.');
  const file = path === '/' ? '/index.html' : path;
  let status = 200;
  let body;
  try {
    body = await readFile(join(site.folder, file));
  } catch {
    status = 404;
    body = await readFile(join(site.folder, '404.html'));
  }
  response.writeHead(status, { ...(status === 200 ? await headersFor(path) : {}), 'Content-Type': TYPES[status === 200 ? extname(file) : '.html'] ?? 'application/octet-stream', 'Content-Length': body.length });
  response.end(body);
});
let port = 0;
const listen = () => new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
await listen();
port = server.address().port;
const base = `http://127.0.0.1:${port}/`;

async function online() {
  if (!server.listening) await listen();
}
async function disconnect() {
  if (!server.listening) return;
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
}
/** No connection: nothing listens, and the browser has forgotten what it may keep of its own accord. */
async function offline(context) {
  await disconnect();
  const page = await context.newPage();
  await (await context.newCDPSession(page)).send('Network.clearBrowserCache');
  await page.close();
}

async function open(profile) {
  const context = await chromium.launchPersistentContext(join(work, profile), { ...BROWSER, viewport: SOFTWARE ? { width: 640, height: 360 } : { width: 1280, height: 720 } });
  await answerNoGpu(context);
  await context.addInitScript((software) => {
    if (software) {
      const GL = WebGL2RenderingContext.prototype;
      for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements', 'clear', 'blitFramebuffer', 'generateMipmap']) GL[name] = () => {};
    }
    if (location.protocol === 'http:' && !localStorage.getItem('check-save')) {
      localStorage.setItem('nsr-preferences', JSON.stringify({ version: 2, quality: 'low' }));
      localStorage.setItem('check-save', 'a saved game that nothing may touch');
    }
    new MutationObserver(() => {
      if (document.querySelector('#boot[data-done]')) window.done ??= Date.now();
    }).observe(document, { subtree: true, childList: true, attributes: true });
  }, SOFTWARE);
  return context;
}

/** Waits until the game has started or said why it cannot. */
async function settled(page) {
  await page.waitForFunction(() => window.done || document.querySelector('#boot[data-failed]'), null, { timeout: 180_000, polling: 250 });
  return page.evaluate(() => ({
    started: Boolean(window.done),
    done: window.done,
    message: document.querySelector('#boot [role="status"]')?.textContent ?? '',
    build: document.querySelector('meta[name="velox-build"]')?.content ?? null,
    menu: document.querySelectorAll('#ui button').length,
  }));
}

/** `error` is set where no page came at all. */
async function visit(context, path = '') {
  const page = await context.newPage();
  const seen = [];
  const errors = [];
  page.on('response', (r) => seen.push({ url: r.url(), worker: r.fromServiceWorker(), status: r.status() }));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  let first;
  try {
    first = await page.goto(base + path, { timeout: 90_000 });
  } catch (error) {
    return { page, seen, errors, error: error.message.split('\n')[0] };
  }
  const result = { page, seen, errors, status: first.status(), worker: first.fromServiceWorker() };
  const isGame = result.status === 200 && (await page.locator('#boot').count()) > 0;
  return isGame ? { ...result, ...(await settled(page)) } : result;
}

const stored = (page) => page.evaluate(async () => ({
  shells: (await caches.keys()).filter((name) => name.startsWith('nsr-shell-') && name !== 'nsr-shell-state').sort(),
  all: (await caches.keys()).filter((name) => name.startsWith('nsr-shell-')).length,
  graphics: (await (await caches.open('nsr-files')).keys()).map((r) => r.url).sort().join(' '),
  save: localStorage.getItem('check-save'),
  workers: (await navigator.serviceWorker.getRegistrations()).length,
}));

/** Asks the page again and again until `test` holds. */
async function until(page, test, arg, seconds = 90) {
  for (let i = 0; i < seconds * 4; i++) {
    if (await page.evaluate(test, arg).catch(() => false)) return true;
    await page.waitForTimeout(250);
  }
  return false;
}
/** Waits for the server to be asked for this. */
async function requested(page, path, seconds = 90) {
  for (let i = 0; i < seconds * 4 && !site.log.some((r) => r.path === path); i++) await page.waitForTimeout(250);
  return site.log.some((r) => r.path === path);
}
/** The copy of this build is complete and its worker in charge of the address. */
const kept = (page, id) => until(page, async (build) => {
  const registration = await navigator.serviceWorker.getRegistration();
  const names = (await caches.keys()).filter((name) => name.startsWith('nsr-shell-') && name !== 'nsr-shell-state');
  return !registration?.installing && !registration?.waiting && registration?.active?.state === 'activated' && names.join() === `nsr-shell-${build}`;
}, id);
const gone = (page) => until(page, async () => (await navigator.serviceWorker.getRegistrations()).length === 0 && !(await caches.keys()).some((name) => name.startsWith('nsr-shell-')), null);

async function starts(context, label, id, path = '') {
  const run = await visit(context, path);
  check(label, run.started === true && run.build === id && run.menu > 0 && run.errors.length === 0, run.error ?? [`build ${run.build}`, run.message, ...run.errors.slice(0, 3)].join(' | '));
  return run;
}
async function doesNotOpen(context, label, path = '') {
  const run = await visit(context, path);
  check(label, run.error !== undefined, run.error ?? `opened: build ${run.build}, ${run.message}`);
  await run.page.close();
}

const context = await open('profile');

console.log('\nFirst visit');
let run = await starts(context, 'the game starts', A);
check('nothing comes from a worker on the first visit', run.seen.every((r) => !r.worker));
check('a copy of this build is made', await kept(run.page, A));
const asked = site.log.find((r) => r.path === '/sw.js');
check('the worker is asked for only after the game has loaded', asked !== undefined && asked.at >= run.done, `${asked && asked.at - run.done} ms after`);
const original = await stored(run.page);
const size = await run.page.evaluate(async (id) => {
  const cache = await caches.open(`nsr-shell-${id}`);
  const sizes = await Promise.all((await cache.keys()).map(async (key) => (await (await cache.match(key)).arrayBuffer()).byteLength));
  return { files: sizes.length, bytes: sizes.reduce((a, b) => a + b, 0) };
}, A);
console.log(`      the copy: ${size.files} files, ${(size.bytes / 1e6).toFixed(2)} MB`);
check('it holds every file of the list', size.files === (await filesOf(releases.a)).length);
const same = async (page, label) => {
  const now = await stored(page);
  check(`${label}: the saved game and the graphics are as they were`, now.save === original.save && now.graphics === original.graphics);
};
await run.page.close();

console.log('\nOnline, with the copy there');
// This tab stays open to the end, as one that a player has forgotten: a worker is then not let go of at once.
const forgotten = (await visit(context, 'licences.txt')).page;
await forgotten.evaluate(() => caches.delete('nsr-files'));
run = await starts(context, 'the game starts, downloading its graphics again', A);
const graphics = run.seen.filter((r) => /\.(glb|webp|bin)(\?|$)/.test(r.url) && !r.url.startsWith('blob:'));
check('no graphics go through the worker', graphics.length > 40 && graphics.every((r) => !r.worker), `${graphics.length} files`);
check('the page does', run.worker === true);
await same(run.page, 'after it');
await run.page.close();
for (const [path, status] of [['?benchmark', 200], ['room/AAAAAA', 426]]) {
  const page = await context.newPage();
  const response = await page.goto(base + path);
  check(`${path} is not the worker's business`, !response.fromServiceWorker() && response.status() === status, `status ${response.status()}`);
  await page.close();
}
site.faults.set('/', { status: 503, body: 'Down for a moment' });
run = await visit(context);
check('an error from the server is passed on, not covered by the copy', run.status === 503, `status ${run.status}`);
await run.page.close();
site.faults.clear();

console.log('\nNo connection');
await offline(context);
for (const [track, label] of [['', 'the city'], ['?track=whitepine', 'the snow, never loaded before'], ['?track=varnmoor', 'the highway, never loaded before']]) {
  const page = (await starts(context, `${label} opens and reaches the menu`, A, track)).page;
  await page.close();
}
run = await starts(context, 'it opens again', A);
const reloaded = run.page.waitForEvent('load', { timeout: 90_000 });
await run.page.evaluate(() => location.replace('?track=whitepine'));
await reloaded;
const after = await settled(run.page);
check('going to another route from there works', after.started && after.build === A, after.message);
await same(run.page, 'offline');
await run.page.close();
await context.setOffline(true);
await (await starts(context, 'it opens when the browser itself knows it is offline', A)).page.close();
await context.setOffline(false);
await doesNotOpen(context, '?benchmark does not open, as without a copy', '?benchmark');
await doesNotOpen(context, '/room/ does not open, as without a copy', 'room/AAAAAA');

console.log('\nNo connection and some graphics gone');
await online();
run = await visit(context);
await run.page.evaluate(async () => {
  const cache = await caches.open('nsr-files');
  await cache.delete((await cache.keys()).find((r) => r.url.includes('.glb')));
});
await run.page.close();
await offline(context);
for (const browserKnows of [false, true]) {
  await context.setOffline(browserKnows);
  const page = await context.newPage();
  let loads = 0;
  page.on('load', () => loads++);
  await page.goto(base);
  const told = await settled(page);
  await page.waitForTimeout(8000);
  check(`a plain message, and no reloading in a circle${browserKnows ? ' (browser offline)' : ''}`, !told.started && /could not all be downloaded|offline/i.test(told.message) && loads === 1, `${loads} load(s): ${told.message}`);
  await page.close();
}
await context.setOffline(false);
await online();
run = await starts(context, 'with a connection the missing file is fetched again', A);
await same(run.page, 'repaired');
await run.page.close();

console.log('\nA new release whose copy cannot be made, while a tab of the old one is open');
const oldTab = (await starts(context, 'a tab of release A', A)).page;
site.folder = releases.b;
const broken = await snowOrHighway(releases.b);
for (const [fault, label] of [[{ status: 200, type: 'text/html', body: '<h1>Log in to this network</h1>' }, 'tampered'], [{ status: 404, body: 'Not found' }, 'missing']]) {
  await online();
  site.faults.set(broken, fault);
  site.log.length = 0;
  run = await starts(context, `online the new release arrives (one file ${label})`, B);
  check('the copy is asked for', await requested(run.page, broken));
  check('nothing of it is kept', await until(run.page, async (id) => !(await navigator.serviceWorker.getRegistration()).installing && !(await caches.keys()).includes(`nsr-shell-${id}`), B));
  check('the copy of the old release stays', (await stored(run.page)).shells.join() === `nsr-shell-${A}`);
  await run.page.close();
  await offline(context);
  await doesNotOpen(context, 'offline neither opens: the old release is never offered again');
}

console.log('\nBack without a connection, to a page out of the browser\'s memory');
await online();
site.folder = releases.a;
site.faults.clear();
const history = (await starts(context, 'release A', A, '?track=whitepine')).page;
site.folder = releases.b;
site.faults.set(broken, { status: 404, body: 'Not found' });
await history.goto(base);
check('then B in the same tab, whose copy fails', (await settled(history)).build === B);
await disconnect();
await history.goBack();
const remembered = await settled(history);
check('Back shows A, as it does without a copy', remembered.build === A, `${remembered.build} ${remembered.message}`);
await history.close();
await doesNotOpen(context, 'and A is still not offered');

console.log('\nThe new release arrives whole');
await online();
site.faults.clear();
run = await starts(context, 'online', B);
check('its copy takes the place of the old one', await kept(run.page, B));
await same(run.page, 'after the update');
await run.page.close();
await offline(context);
await (await starts(context, 'offline it is the new release', B)).page.close();
const again = oldTab.waitForEvent('load', { timeout: 90_000 });
await oldTab.reload();
await again;
check('the tab of the old release, reloaded offline, is the new one too', (await settled(oldTab)).build === B);
await oldTab.close();

console.log('\nBack to the earlier release');
await online();
site.folder = releases.a;
run = await starts(context, 'online it arrives', A);
check('its copy is made again', await kept(run.page, A));
await run.page.close();
await offline(context);
await (await starts(context, 'offline it is what the server last gave', A)).page.close();

console.log('\nBack to a release from before there was a copy');
await online();
site.folder = releases.before;
run = await starts(context, 'online it arrives, though the worker is still there', null);
await same(run.page, 'with it');
await run.page.close();
await offline(context);
await doesNotOpen(context, 'offline the newer copy is not offered: this older one does not say what it is');
await online();
site.folder = releases.b;
run = await starts(context, 'the next release with a copy arrives', B);
check('and has one', await kept(run.page, B));
await run.page.close();

console.log('\nSwitched off');
site.folder = releases.off;
run = await starts(context, 'online the game is as always', null);
check('the worker and every copy are gone', await gone(run.page));
await same(run.page, 'switched off');
await run.page.close();
run = await starts(context, 'the next visit', null);
check('nothing comes from a worker', run.seen.every((r) => !r.worker));
check('and nothing is made again', await run.page.waitForTimeout(5000).then(async () => (await stored(run.page)).workers === 0 && (await stored(run.page)).all === 0));
await run.page.close();
await offline(context);
await doesNotOpen(context, 'offline nothing opens, as before there was a copy');

console.log('\nOn again');
await online();
site.folder = releases.a;
run = await starts(context, 'online', A);
check('the copy is made', await kept(run.page, A));
await run.page.close();
await offline(context);
await (await starts(context, 'offline it opens', A)).page.close();

console.log('\nSwitched off when the page does not work');
await online();
site.folder = releases.off;
site.faults.set('/', { status: 200, type: 'text/html', body: '<h1>A page without any code</h1>' });
run = await visit(context);
check('the worker removes itself without help from the page', await gone(run.page));
await run.page.close();
site.faults.clear();

console.log('\nSwitched off when the old worker does not work');
const faulty = join(work, 'faulty');
await cp(releases.a, faulty, { recursive: true });
await writeFile(join(faulty, 'sw.js'), `self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('fetch', (event) => event.request.mode === 'navigate' && event.respondWith(new Response('<h1>stuck</h1>', { headers: { 'Content-Type': 'text/html' } })));
`);
site.folder = faulty;
run = await starts(context, 'a worker that answers every visit with a wrong page gets in', A);
check('and is in charge', await until(run.page, async () => (await navigator.serviceWorker.getRegistration())?.active?.state === 'activated'));
await run.page.close();
site.folder = releases.off;
run = await visit(context);
check('the first visit still gets the wrong page', (await run.page.locator('h1').allTextContents()).join() === 'stuck');
check('but the worker removes itself', await gone(run.page));
await run.page.close();
run = await starts(context, 'the second visit is the game', null);
await same(run.page, 'at the end');
await run.page.close();
await context.close();

console.log('\nA first visit on which one file is not right');
site.folder = releases.a;
site.faults.set(await snowOrHighway(releases.a), { status: 200, type: 'text/javascript', body: '// not this' });
const fresh = await open('fresh');
site.log.length = 0;
run = await starts(fresh, 'the game starts as ever', A);
check('the copy is asked for', await requested(run.page, [...site.faults.keys()][0]));
await run.page.waitForTimeout(3000);
check('no copy is kept', (await stored(run.page)).shells.length === 0);
await run.page.close();
await offline(fresh);
await doesNotOpen(fresh, 'offline nothing opens');
await fresh.close();

if (server.listening) {
  server.closeAllConnections();
  server.close();
}
await rm(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }).catch(() => {});
console.log(failures ? `\n${failures} failed` : '\nall passed');
process.exit(failures > 0 ? 1 : 0);
