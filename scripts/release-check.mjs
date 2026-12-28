// npm run release:check, after npm run release: starts the folder the way a player does and tries it in Chrome.
import { execFileSync, spawn } from 'node:child_process';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { answerNoGpu } from './browser.mjs';

const ADDRESS = 'http://127.0.0.1:47307/';
let failures = 0;
function check(label, ok, detail = '') {
  if (!ok) failures++;
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${label}${detail && `  (${detail})`}`);
}
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function start(folder) {
  const command = `""${join(folder, 'Start game.cmd')}" -NoBrowser"`;
  const child = spawn('cmd.exe', ['/d', '/s', '/c', command], { windowsVerbatimArguments: true, cwd: tmpdir(), stdio: ['ignore', 'pipe', 'pipe'] });
  let said = '';
  child.stdout.on('data', (d) => (said += d));
  child.stderr.on('data', (d) => (said += d));
  for (let i = 0; i < 120 && child.exitCode === null; i++) {
    if (said.includes('Playing at')) break;
    await pause(250);
  }
  return { child, said: () => said };
}
const stop = async ({ child }) => {
  try {
    execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  } catch {
    // Already closed.
  }
  await pause(800);
};

const room = await mkdtemp(join(tmpdir(), 'nsr-release-'));
// Names that trip careless scripts.
const first = join(room, 'My games & more [1] é');
const second = join(room, 'update');
await cp(join('dist-release', 'Velox'), first, { recursive: true });
await cp(first, second, { recursive: true });
await writeFile(join(second, 'server', 'version.txt'), 'next-version\n');

let server = await start(first);
const version = (await readFile(join(first, 'server', 'version.txt'), 'utf8')).trim();
check('starts from a folder with an awkward name', server.said().includes('Playing at'), server.said().trim().split(/\r?\n/)[0]);
const outside = await fetch(`${ADDRESS}..%2fserver/serve.ps1`);
check('nothing outside the game folder is served', outside.status === 404, String(outside.status));
const again = await start(first);
check('a second start finds the first one', /already running/.test(again.said()), again.said().trim().slice(0, 60));
await stop(again);

const profile = join(room, 'profile');
const open = () => chromium.launchPersistentContext(profile, {
  channel: 'chrome',
  viewport: { width: 1280, height: 720 },
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--force_high_performance_gpu'],
});
let context = await open();
const problems = [];
const outward = [];
let served = 0;
const graphics = [];
const watch = async () => {
  await answerNoGpu(context);
  // Every file is loaded at any quality, and this is no test of the picture.
  await context.addInitScript(() => {
    // A new tab starts on a blank page, which has no storage.
    if (location.protocol === 'http:') localStorage.getItem('nsr-preferences') ?? localStorage.setItem('nsr-preferences', JSON.stringify({ version: 2, quality: 'low' }));
  });
  await context.route('**/*', (route) => {
    const url = route.request().url();
    if (url.startsWith(ADDRESS) || /^(data|blob):/.test(url)) return route.continue();
    outward.push(url);
    return route.abort();
  });
  context.on('response', (r) => {
    if (!r.url().startsWith(ADDRESS)) return;
    served++;
    if (r.status() !== 200) problems.push(`${r.status()} ${r.url()}`);
  });
  context.on('request', (r) => /\.(glb|webp|bin)(\?|$)/.test(r.url()) && r.url().startsWith(ADDRESS) && graphics.push(r.url()));
  context.on('requestfailed', (r) => r.url().startsWith(ADDRESS) && problems.push(`failed ${r.url()}`));
  context.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  context.on('weberror', (e) => problems.push(String(e.error())));
};
await watch();
const visit = async (query) => {
  const page = await context.newPage();
  await page.goto(ADDRESS + query);
  await page.waitForFunction(() => !document.querySelector('#boot') || document.querySelector('#boot[data-failed]'), null, { timeout: 120_000 });
  return page;
};

let firstVisit = 0;
for (const track of ['boulevard', 'whitepine', 'varnmoor']) {
  const before = problems.length;
  const began = Date.now();
  const page = await visit(`?track=${track}`);
  await page.waitForTimeout(1500);
  const failed = await page.locator('#boot[data-failed]').count();
  check(`${track} loads`, failed === 0 && problems.length === before, problems.slice(before).join(' | ') || `${served} files so far, ${((Date.now() - began) / 1000).toFixed(0)} s`);
  await page.screenshot({ path: join('dist-release', `check-${track}.png`) });
  await page.close();
  firstVisit ||= graphics.length;
}
check('the graphics are downloaded once', firstVisit > 0 && graphics.length === firstVisit, `first visit ${firstVisit} files, later ones ${graphics.length - firstVisit}`);

const page = await visit('?track=copperyard&tune=1&stage=0&wipe=0.5&mock=1&start=900&speed=300&autodrive=1&t=5&car=hyper&garage=1');
check('the address keeps only what players need', new URL(page.url()).search === '?track=copperyard', new URL(page.url()).search);
check('no tuning panel, no debug hook', await page.evaluate(() => !document.querySelector('.nsr-tune') && !('__game' in window)));
await page.evaluate(() => {
  localStorage.setItem('nsr-preferences', JSON.stringify({ ...JSON.parse(localStorage.getItem('nsr-preferences') ?? '{}'), version: 2, units: 'mph' }));
  localStorage.setItem('nsr-check', 'kept');
});
await context.close();
await stop(server);

server = await start(second);
check('an update starts from another folder', server.said().includes('next-version'), `after ${version}`);
context = await open();
await watch();
const updated = await visit('');
const kept = await updated.evaluate(() => [localStorage.getItem('nsr-check'), JSON.parse(localStorage.getItem('nsr-preferences') ?? '{}').units]);
check('saves are still there after the update', kept[0] === 'kept' && kept[1] === 'mph', kept.join(', '));
check('no request left this computer', outward.length === 0, outward.slice(0, 3).join(' ') || `${served} files served`);
check('no errors', problems.length === 0, [...new Set(problems)].slice(0, 4).join(' | ') || 'none');
await context.close();
await stop(server);
await rm(room, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }).catch(() => {});
process.exit(failures > 0 ? 1 : 0);
