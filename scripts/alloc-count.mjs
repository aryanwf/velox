// node scripts/alloc-count.mjs [--track boulevard --weather rain --event boulevard-sprint --mode race] [--view chase]
//   [--warmup 1800] [--frames 1200] [--quality high] [--exact 1] [--top 40] [--json file]
// What the game throws away while it is driven: bytes of JavaScript memory per frame and per simulation step, by the
// function that asked for them, and how often the memory is collected. The game runs its own loop, with its HUD and
// sound, and drives itself. Its clock is told that every frame took 1/60 s, however long it really did.
// --exact 1 stops the engine from merging functions into each other, so that the places are named rightly; it adds
// allocations of its own, so take the totals from a run without it.
// --online ws://127.0.0.1:8787/room/ [--players 8]: a race of a room instead, on `npm run dev` in server/.
// Run from the root of the checkout to be measured. With NSR_SOFTWARE=1 nothing is drawn: what the game's own code
// allocates is the same, what the graphics driver allocates is not.
import { writeFileSync } from 'node:fs';
import { SourceMap } from 'node:module';
import { parseArgs } from 'node:util';
import { BROWSER, SOFTWARE, withGame } from './browser.mjs';

const text = (value) => ({ type: 'string', default: value });
const { values: opt } = parseArgs({
  options: {
    track: text('boulevard'), weather: text('rain'), event: text('boulevard-sprint'), mode: text('race'), view: text('chase'), quality: text('high'),
    width: text(SOFTWARE ? '640' : '1920'), height: text(SOFTWARE ? '360' : '1080'), warmup: text('1800'), frames: text('1200'),
    exact: text('0'), top: text('40'), json: { type: 'string' }, online: { type: 'string' }, players: text('4'),
  },
});
// A room and its players would count against the daily limit of the live server.
if (opt.online && !['127.0.0.1', 'localhost'].includes(new URL(opt.online).hostname)) {
  console.error(`--online takes a room server on this machine only (127.0.0.1 or localhost), not ${opt.online}`);
  process.exit(1);
}
if (opt.online) process.env.VITE_ROOM_SERVER = opt.online;
if (opt.exact === '1') BROWSER.args.push('--js-flags=--no-turbo-inlining --no-maglev-inlining');

/** Leaves out the drawing itself, which takes seconds per picture on a processor. */
function skipDraws() {
  const GL = WebGL2RenderingContext.prototype;
  for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements', 'clear', 'blitFramebuffer', 'generateMipmap']) GL[name] = () => {};
}

/** Keeps hold of the sound device, to see that it runs. */
function watch() {
  let sound = null;
  window.AudioContext = class extends AudioContext {
    constructor(...args) {
      super(...args);
      sound = this;
    }
  };
  let frames = 0;
  let wake = null;
  let target = 0;
  window.__alloc = {
    now: () => ({ frames, time: window.__game.state.time, mode: window.__game.state.mode, s: window.__game.state.position.s, sound: sound?.state ?? 'none', soundTime: sound?.currentTime ?? 0 }),
    /** From now on every frame is 1/60 s after the one before. */
    pace() {
      const real = window.requestAnimationFrame.bind(window);
      let now = performance.now();
      let next = null;
      performance.now = () => now;
      window.requestAnimationFrame = (callback) => ((next = callback), 0);
      const tick = () => {
        const callback = next;
        if (callback) {
          next = null;
          now += 1000 / 60;
          callback(now);
          if (++frames === target) wake();
        }
        real(tick);
      };
      real(tick);
    },
    /** Resolves after so many more frames. */
    run: (more) => new Promise((resolve) => ((target = frames + more), (wake = resolve))),
  };
}

/** A room hosted by this page; players that Node moves along join in the cars of the others. */
async function openRoom(page, server) {
  const { Table, until } = await server.ssrLoadModule('/server/live/players.ts');
  const { defaultVehicleConfig, VEHICLE_MODELS } = await server.ssrLoadModule('/src/core/vehicleConfig.ts');
  const reloaded = page.waitForEvent('load', { timeout: 150_000 });
  await page.evaluate(({ track, weather }) => {
    const { online } = window.__game;
    online.create('p0', online.look('h7'), { track, weather, time: 'night', laps: 3, max: 8 });
  }, opt);
  await reloaded;
  await page.waitForFunction(() => window.__game?.state.ready === true && window.__game.online.view.phase === 'lobby', null, { timeout: 150_000 });
  const code = await page.evaluate(() => window.__game.online.view.code);
  const table = new Table(Number(new URL(opt.online).port));
  const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
  for (let i = 1; i < Number(opt.players); i++) {
    const player = table.join(code, `p${i}`, 45 - i, undefined, origin);
    await until('a player is in', () => player.session.room !== null);
    player.session.setCar(`p${i}`, defaultVehicleConfig(VEHICLE_MODELS[i % VEHICLE_MODELS.length]));
  }
  await page.waitForFunction((n) => window.__game.online.view.room.players.length === n, Number(opt.players));
  return table;
}

/** Names a place in the served code by the file and line it was written in. */
function places() {
  const maps = new Map();
  const load = async (url) => {
    if (!url.startsWith('http')) return null;
    const source = await (await fetch(url)).text();
    const inline = source.match(/\/\/# sourceMappingURL=data:application\/json[^,]*base64,([A-Za-z0-9+/=]+)\s*$/);
    if (inline) return new SourceMap(JSON.parse(Buffer.from(inline[1], 'base64').toString()));
    const beside = source.match(/\/\/# sourceMappingURL=(\S+\.map\S*)\s*$/);
    return beside ? new SourceMap(await (await fetch(new URL(beside[1], url))).json()) : null;
  };
  return async ({ url, functionName, lineNumber, columnNumber }) => {
    if (!url) return { file: '', name: functionName || '(engine)' };
    if (!maps.has(url)) maps.set(url, load(url).catch(() => null));
    const map = await maps.get(url);
    const at = map?.findEntry(lineNumber, columnNumber);
    const path = new URL(url).pathname.slice(1);
    const dep = /node_modules|\.vite\/deps/.test(path);
    const file = dep && /three/.test(path) ? 'three' : path;
    return { file, line: dep ? null : (at?.originalLine ?? lineNumber) + 1, name: functionName || '(anonymous)', three: file === 'three' };
  };
}

const label = (p) => (p.file ? `${p.name} ${p.file}${p.line ? `:${p.line}` : ''}` : p.name);

/** Which part of the frame a stack belongs to. */
function areaOf(stack) {
  const has = (test) => stack.some(test);
  const ours = (file, name) => has((p) => p.file.startsWith(file) && (!name || p.name === name));
  if (ours('src/core/loop.ts') || ours('src/game/index.ts', 'step') || ours('src/game/simulation.ts')) return 'simulation steps';
  if (ours('src/render/')) return 'render';
  if (ours('src/world/')) return 'world';
  if (ours('src/vehicles/')) return 'vehicles';
  if (ours('src/ui/')) return 'ui (HUD)';
  if (ours('src/game/audio/')) return 'sound';
  if (ours('src/game/')) return 'game update (camera, rumble)';
  if (ours('src/net/')) return 'online';
  if (ours('src/main.ts')) return 'main loop';
  return 'outside the game (browser, harness)';
}

async function summarise(profile) {
  const name = places();
  const byPlace = new Map();
  const byArea = new Map();
  let total = 0;
  const add = (map, key, n) => map.set(key, (map.get(key) ?? 0) + n);
  const walk = async (node, stack) => {
    const here = node.callFrame.functionName === '(root)' ? stack : [await name(node.callFrame), ...stack];
    if (node.selfSize) {
      total += node.selfSize;
      add(byArea, areaOf(here), node.selfSize);
      // The place in the game that asked, and what allocated on its behalf, if that was not the place itself.
      const at = here.findIndex((p) => p.file.startsWith('src/'));
      const own = at < 0 ? null : here[at];
      const inner = here[0];
      const by = !inner ? '(no script)' : inner === own ? null : inner.three ? `three: ${inner.name}` : label(inner);
      add(byPlace, `${own ? label(own) : '(not the game)'}${by ? ` [${by}]` : ''}`, node.selfSize);
    }
    for (const child of node.children) await walk(child, here);
  };
  await walk(profile.head, []);
  return { total, byPlace: [...byPlace].sort((a, b) => b[1] - a[1]), byArea: [...byArea].sort((a, b) => b[1] - a[1]) };
}

/** Collections during `run`, from the engine's own trace. */
async function collections(client, run) {
  const events = [];
  const collect = ({ value }) => events.push(...value);
  client.on('Tracing.dataCollected', collect);
  await client.send('Tracing.start', { categories: 'devtools.timeline,v8', transferMode: 'ReportEvents' });
  await run();
  const done = new Promise((resolve) => client.once('Tracing.tracingComplete', resolve));
  await client.send('Tracing.end');
  await done;
  client.off('Tracing.dataCollected', collect);
  const count = (name) => events.filter((e) => e.name === name && (e.ph === 'X' || e.ph === 'B')).length;
  return { minor: count('MinorGC'), major: count('MajorGC') };
}

await withGame({ width: Number(opt.width), height: Number(opt.height) }, async (context, base, server) => {
  if (SOFTWARE) await context.addInitScript(skipDraws);
  await context.addInitScript(watch);
  await context.addInitScript(({ event, mode, view, track, weather, quality, online }) => {
    if (location.protocol !== 'http:') return;
    localStorage.setItem('nsr-preferences', JSON.stringify({ version: 2, quality, cameraView: view }));
    localStorage.setItem('nsr-save', JSON.stringify({ version: 7, reputation: 1000 }));
    if (!online) sessionStorage.setItem('nsr-journey', JSON.stringify({ setup: { eventId: event, modeId: mode, trackId: track, difficultyId: null, condition: weather, time: null }, map: '', route: '', path: '' }));
  }, opt);
  const page = await context.newPage();
  page.setDefaultTimeout(600_000);
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${base}?${new URLSearchParams({ track: opt.track, weather: opt.weather, quality: opt.quality })}`);
  await page.waitForFunction(() => window.__game?.state.ready === true, null, { timeout: 300_000 });
  const table = opt.online ? await openRoom(page, server) : null;
  if (table) {
    await page.waitForTimeout(3000);
    table.ready();
    // A key, or the browser allows no sound.
    await page.keyboard.press('Shift');
    await page.evaluate(() => window.__game.online.ready(true));
    await page.waitForFunction(() => window.__game.online.view.phase === 'countdown');
  } else {
    await page.waitForSelector('.grid-field li', { state: 'visible', timeout: 10_000 }).catch(() => {});
    await page.keyboard.press('Enter');
  }
  await page.waitForTimeout(500);
  const run = (frames) => page.evaluate((n) => window.__alloc.run(n), Number(frames));
  await page.evaluate(() => {
    window.__game.drive(true);
    window.__alloc.pace();
  });
  await run(opt.warmup);

  const client = await context.newCDPSession(page);
  const now = () => page.evaluate(() => window.__alloc.now());
  const wait = () => run(opt.frames);

  const a = await now();
  const gc = await collections(client, wait);
  const b = await now();
  await client.send('HeapProfiler.enable');
  await client.send('HeapProfiler.startSampling', { samplingInterval: 512, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
  await wait();
  const { profile } = await client.send('HeapProfiler.stopSampling');
  const c = await now();
  const { total, byPlace, byArea } = await summarise(profile);

  const frames = c.frames - b.frames;
  const steps = Math.round((c.time - b.time) * 120);
  const perMinute = 3600 / (b.frames - a.frames);
  const stepBytes = byArea.find(([k]) => k === 'simulation steps')?.[1] ?? 0;
  console.log(`${table ? `online on ${opt.track}, ${opt.players} players` : opt.event}, ${opt.weather}, ${opt.quality}, ${opt.view} view${opt.exact === '1' ? ', functions not merged' : ''}`);
  console.log(`driven: ${c.mode}, at ${c.s.toFixed(0)} m, sound ${c.sound} (${(c.soundTime - a.soundTime).toFixed(1)} s of it while measured), ${frames} frames, ${steps} steps`);
  console.log(`per frame ${(total / frames / 1024).toFixed(1)} KB, of it simulation steps ${(stepBytes / frames / 1024).toFixed(1)} KB (${(stepBytes / steps).toFixed(0)} bytes per step)`);
  console.log(`collections per minute at 60 frames/s: ${(gc.minor * perMinute).toFixed(1)} minor, ${(gc.major * perMinute).toFixed(1)} major (counted over ${b.frames - a.frames} frames)`);
  console.log(`by part of the frame, bytes per frame:\n${byArea.map(([k, v]) => `  ${(v / frames).toFixed(0).padStart(7)}  ${k}`).join('\n')}`);
  console.log(`by place, bytes per frame:\n${byPlace.slice(0, Number(opt.top)).map(([k, v]) => `  ${(v / frames).toFixed(0).padStart(7)}  ${k}`).join('\n')}`);
  if (opt.json) writeFileSync(opt.json, JSON.stringify({ frames, steps, total, stepBytes, gc, perMinute, byArea, byPlace }));
  if (errors.length) console.log(`errors: ${[...new Set(errors)].join('\n')}`);
  table?.end();
});
process.exit(0);
