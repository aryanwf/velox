// npm run load:check, after npm run build [-- <folder with a build>]: the loading screen in Chrome. A first and a
// second visit on every map, how long the bar ever stands, a dropped file, a lost connection and a full device.
// With NSR_SOFTWARE=1 nothing is drawn, on a small window: what is loaded holds, what it takes in time does not.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { preview } from 'vite';
import { answerNoGpu, BROWSER, SOFTWARE } from './browser.mjs';

const folder = process.argv[2] ?? 'dist';
const GRAPHICS = /\.(glb|webp|ktx2|bin)(\?|$)/;
/** A home connection, in bytes per second, so that the download lasts long enough to be seen. */
const LINE = 10e6;
let failures = 0;
function check(label, ok, detail = '') {
  if (!ok) failures++;
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${label}${detail && `  (${detail})`}`);
}

const server = await preview({ logLevel: 'error', build: { outDir: folder }, preview: { host: '127.0.0.1', port: 0 } });
const base = server.resolvedUrls.local[0];
const profile = await mkdtemp(join(tmpdir(), 'nsr-load-'));
const open = async () => {
  const context = await chromium.launchPersistentContext(profile, { ...BROWSER, viewport: SOFTWARE ? { width: 640, height: 360 } : { width: 1920, height: 1080 } });
  await answerNoGpu(context);
  if (SOFTWARE) {
    await context.addInitScript(() => {
      const GL = WebGL2RenderingContext.prototype;
      for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements', 'clear', 'blitFramebuffer', 'generateMipmap']) GL[name] = () => {};
    });
  }
  return context;
};

/** Every value of the bar and its line, with the time. */
const record = () => {
  window.bar = [];
  new MutationObserver(() => {
    const screen = document.querySelector('#boot');
    if (!screen) return;
    const share = Number(screen.style.getPropertyValue('--share'));
    const text = screen.querySelector('[role="status"]')?.textContent ?? '';
    const last = window.bar.at(-1);
    if (!last || last[1] !== share || last[2] !== text) window.bar.push([performance.now(), share, text]);
    if (screen.hasAttribute('data-done') && !window.done) window.done = performance.now();
  }).observe(document, { subtree: true, childList: true, characterData: true, attributes: true });
};

async function visit(context, query, { line, before } = {}) {
  const page = await context.newPage();
  const fetched = [];
  const errors = [];
  page.on('request', (r) => GRAPHICS.test(r.url()) && !r.url().startsWith('blob:') && fetched.push(r.url()));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.addInitScript(record);
  if (line) {
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 20, downloadThroughput: line, uploadThroughput: line });
  }
  await before?.(page);
  await page.goto(base + query);
  await page.waitForFunction(() => window.done || document.querySelector('#boot[data-failed]'), null, { timeout: 180_000, polling: 250 });
  return { page, fetched, errors };
}

async function measure(page) {
  const { bar, done } = await page.evaluate(() => ({ bar: window.bar, done: window.done }));
  let still = 0;
  let where = '';
  let back = 0;
  let moved = bar[0];
  for (const entry of bar) {
    if (entry[1] < moved[1]) back++;
    if (entry[1] === moved[1]) continue;
    if (entry[0] - moved[0] > still) [still, where] = [entry[0] - moved[0], `${moved[2]} at ${Math.round(moved[1] * 100)} %`];
    moved = entry;
  }
  return { bar, seconds: done / 1000, still: still / 1000, where, back, texts: [...new Set(bar.map((e) => e[2]))] };
}

let context = await open();
for (const [track, visitOf, line] of [['boulevard', 'first visit', LINE], ['boulevard', 'second visit'], ['whitepine', 'first visit to the snow'], ['varnmoor', 'first visit to the highway']]) {
  const { page, fetched, errors } = await visit(context, `?track=${track}`, { line });
  const m = await measure(page);
  console.log(`      ${track}, ${visitOf}: ${m.seconds.toFixed(1)} s, ${fetched.length} graphics files asked for, longest standstill ${m.still.toFixed(1)} s (${m.where})`);
  if (line) {
    const downloads = m.texts.filter((t) => t.startsWith('Downloading'));
    console.log(`      e.g. "${downloads[Math.floor(downloads.length / 2)]}", "${m.texts.filter((t) => /shader \d/.test(t)).at(-1) ?? 'no shader had to be waited for'}"`);
    check('the download is counted up', downloads.length > 5, `${downloads.length} values`);
  } else check('nothing is downloaded again', fetched.length === 0, `${fetched.length} requests`);
  if (visitOf === 'first visit') check('each file is asked for once', new Set(fetched).size === fetched.length, `${fetched.length} requests, ${new Set(fetched).size} files`);
  check('the bar never goes back', m.back === 0);
  // On a processor the first picture alone can take longer.
  if (!SOFTWARE) check('the bar never stands for 3 s', m.still < 3, `${m.still.toFixed(1)} s`);
  check('no errors', errors.length === 0, errors.slice(0, 3).join(' | '));
  await page.close();
}

const forget = (page) => page.evaluate(() => caches.delete('nsr-files'));
{
  const { page } = await visit(context, '?track=boulevard');
  await forget(page);
  await page.close();
  let dropped = 0;
  const run = await visit(context, '?track=boulevard', { before: (p) => p.route(/h7[^/]*\.glb/, (route) => (dropped++ ? route.continue() : route.abort())) });
  const failed = await run.page.locator('#boot[data-failed]').count();
  check('a file that fails is asked for again', failed === 0 && dropped === 2, `${dropped} requests`);
  await forget(run.page);
  await run.page.close();
}
{
  // Slowed down here rather than by the browser's own emulation, which would hide the lost connection.
  const slow = (p) => p.route(GRAPHICS, (route) => setTimeout(() => route.continue().catch(() => {}), 1500));
  const run = await visit(context, '?track=boulevard', {
    before: async (p) => {
      await slow(p);
      p.once('request', () => p.waitForFunction(() => /Downloading/.test(document.querySelector('#boot [role="status"]')?.textContent ?? '')).then(() => context.setOffline(true)));
    },
  });
  const text = await run.page.locator('#boot [role="status"]').textContent();
  check('a lost connection is said plainly', /offline/i.test(text), text);
  const reloaded = run.page.waitForEvent('load', { timeout: 60_000 });
  await context.setOffline(false);
  await reloaded;
  await run.page.waitForFunction(() => window.done, null, { timeout: 180_000 });
  check('it carries on when the connection is back', true, `${run.fetched.length} requests in both tries`);
  await run.page.close();
}
{
  const fill = async (p) => {
    const cdp = await context.newCDPSession(p);
    await cdp.send('Storage.overrideQuotaForOrigin', { origin: new URL(base).origin, quotaSize: 1000 });
  };
  const clear = await context.newPage();
  await clear.goto(base);
  await forget(clear);
  await clear.close();
  const run = await visit(context, '?track=boulevard', { before: fill });
  check('it starts on a device with no room', (await run.page.locator('#boot[data-failed]').count()) === 0 && run.errors.length === 0, run.errors.slice(0, 3).join(' | '));
  await run.page.close();
}
await context.close();
await server.close();
await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }).catch(() => {});
process.exit(failures > 0 ? 1 : 0);
