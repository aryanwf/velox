// node scripts/gpu-count.mjs [--track boulevard --weather rain --event boulevard-sprint --mode race] [--view cockpit]
//   [--frames 20000] [--quality high] [--dynres 0]
// Counts what is created, uploaded and compiled while loading, on the grid and during one whole race, and how much
// graphics memory is held. Also per frame of the race: uploads to buffers and textures, and matrices worked out. Development
// server, so that the game can drive itself and the places can be named.
// --online ws://127.0.0.1:8787/room/ [--players 8]: a race of a room instead, on `npm run dev` in server/.
// With NSR_SOFTWARE=1 nothing is drawn: every upload, compile and allocation happens as before, so the counts hold,
// but the times mean nothing.
import { parseArgs } from 'node:util';
import { SOFTWARE, withGame } from './browser.mjs';

const text = (value) => ({ type: 'string', default: value });
const { values: opt } = parseArgs({
  options: {
    track: text('boulevard'), weather: text('rain'), event: text('boulevard-sprint'), frames: text('20000'), quality: text('high'),
    width: text(SOFTWARE ? '640' : '1920'), height: text(SOFTWARE ? '360' : '1080'), dynres: text('1'), mode: text('race'), view: text('chase'), online: { type: 'string' }, players: text('4'),
  },
});
// Read by the game as it is served.
if (opt.online) process.env.VITE_ROOM_SERVER = opt.online;

/** Runs in the page before the game. */
function instrument() {
  const counts = {};
  const places = {};
  const textures = new Map();
  const buffers = new Map();
  const targets = new Map();
  let watching = false;
  const add = (key, n = 1) => (counts[key] = (counts[key] ?? 0) + n);
  const where = (key) => {
    if (!watching) return;
    const stack = new Error().stack.split('\n').slice(3).filter((l) => !/node_modules|\.vite/.test(l)).slice(0, 3).map((l) => l.trim().replace(/\?[^:]*/, '').replace(/https?:\/\/[^/]+\//, ''));
    const id = `${key} <- ${stack.join(' <- ') || 'three.js'}`;
    places[id] = (places[id] ?? 0) + 1;
  };
  const GL = WebGL2RenderingContext.prototype;
  const wrap = (name, after) => {
    const original = GL[name];
    GL[name] = function (...args) {
      const result = original.apply(this, args);
      after.call(this, args, result);
      return result;
    };
  };
  for (const name of ['createTexture', 'createBuffer', 'createProgram', 'createFramebuffer', 'createRenderbuffer', 'compileShader', 'linkProgram']) {
    wrap(name, () => {
      add(name);
      where(name);
    });
  }
  const BPP = new Map([
    [0x8058, 4], [0x8c43, 4], [0x881a, 8], [0x8814, 16], [0x8229, 1], [0x822b, 2], [0x822d, 2], [0x822f, 4], [0x8230, 8], [0x822e, 4],
    [0x8c3a, 4], [0x8059, 4], [0x81a5, 2], [0x81a6, 4], [0x8cac, 4], [0x88f0, 4], [0x8cad, 8], [0x1908, 4], [0x8051, 4], [0x8c41, 4], [0x8236, 4], [0x8d70, 16],
  ]);
  const bindingOf = (target) => (target === 0x0de1 ? 0x8069 : target === 0x8c1a ? 0x8c1d : target === 0x806f ? 0x806a : 0x8514);
  const bound = (gl, target) => gl.getParameter(bindingOf(target >= 0x8515 && target <= 0x851a ? 0x8513 : target));
  const setTexture = (gl, target, key, bytes) => {
    const texture = bound(gl, target);
    const entry = textures.get(texture) ?? textures.set(texture, new Map()).get(texture);
    entry.set(key, bytes);
    add('texAlloc');
    add('texAllocBytes', bytes);
    where('texAlloc');
  };
  const chain = (levels, w, h, d, bytesAt) => {
    let bytes = 0;
    for (let i = 0; i < levels; i++) bytes += bytesAt(Math.max(1, w >> i), Math.max(1, h >> i)) * d;
    return bytes;
  };
  const blocks = (format, w, h) => (format >= 0x83f0 && format <= 0x83f1) || format === 0x8c4c || format === 0x8c4d || format === 0x8dbb || format === 0x9274 || format === 0x9275
    ? Math.ceil(w / 4) * Math.ceil(h / 4) * 8
    : Math.ceil(w / 4) * Math.ceil(h / 4) * 16;
  const sizeOf = (format, w, h) => (BPP.has(format) ? w * h * BPP.get(format) : blocks(format, w, h));
  wrap('texStorage2D', function ([target, levels, format, w, h]) {
    setTexture(this, target, 'storage', chain(levels, w, h, target === 0x8513 ? 6 : 1, (a, b) => sizeOf(format, a, b)));
  });
  wrap('texStorage3D', function ([target, levels, format, w, h, d]) {
    setTexture(this, target, 'storage', chain(levels, w, h, d, (a, b) => sizeOf(format, a, b)));
  });
  wrap('texImage2D', function (args) {
    const [target, level, format] = args;
    const source = args.length < 9 ? args[5] : null;
    const w = source ? source.width : args[3];
    const h = source ? source.height : args[4];
    setTexture(this, target, `${target}:${level}`, sizeOf(format, w, h));
  });
  wrap('texImage3D', function ([target, level, format, w, h, d]) {
    setTexture(this, target, `${target}:${level}`, sizeOf(format, w, h) * d);
  });
  wrap('generateMipmap', () => add('generateMipmap'));
  const CHANNELS = { 0x1908: 4, 0x8d99: 4, 0x1907: 3, 0x8227: 2, 0x8228: 2, 0x1903: 1, 0x8d94: 1 };
  const TYPE_BYTES = { 0x1401: 1, 0x140b: 2, 0x1406: 4, 0x1405: 4 };
  const uploaded = (bytes) => {
    add('texUpload');
    add('texUploadBytes', bytes);
    if (bytes > 65536) where('texUpload(big)');
  };
  // By the size of the region: with UNPACK_SKIP_ROWS the whole picture is passed for a part of it.
  const region = (w, h, format, type) => w * h * (CHANNELS[format] ?? 4) * (TYPE_BYTES[type] ?? 1);
  wrap('texSubImage2D', (args) => {
    if (args.length >= 9) return uploaded(region(args[4], args[5], args[6], args[7]));
    const source = args[args.length - 1];
    uploaded(region(source.width, source.height, args[args.length - 3], args[args.length - 2]));
  });
  wrap('texSubImage3D', (args) => uploaded(region(args[5] * args[7], args[6], args[8], args[9])));
  for (const name of ['compressedTexSubImage2D', 'compressedTexSubImage3D']) wrap(name, (args) => uploaded(args.at(-1).byteLength ?? 0));
  wrap('deleteTexture', ([t]) => textures.delete(t));
  wrap('renderbufferStorage', function ([, format, w, h]) {
    targets.set(this.getParameter(0x8ca7), sizeOf(format, w, h));
  });
  wrap('renderbufferStorageMultisample', function ([, samples, format, w, h]) {
    targets.set(this.getParameter(0x8ca7), sizeOf(format, w, h) * Math.max(1, samples));
  });
  wrap('deleteRenderbuffer', ([r]) => targets.delete(r));
  const BINDINGS = { 0x8892: 0x8894, 0x8893: 0x8895, 0x8a11: 0x8a28 };
  wrap('bufferData', function ([target, data]) {
    const bytes = typeof data === 'number' ? data : (data?.byteLength ?? 0);
    buffers.set(this.getParameter(BINDINGS[target] ?? 0x8894), bytes);
    add('bufferData');
    add('bufferDataBytes', bytes);
    where('bufferData');
  });
  wrap('bufferSubData', ([, , data, , length]) => {
    add('bufferSub');
    add('bufferSubBytes', length ? length * data.BYTES_PER_ELEMENT : data.byteLength);
  });
  wrap('deleteBuffer', ([b]) => buffers.delete(b));
  const bitmap = window.createImageBitmap;
  window.createImageBitmap = (...args) => (add('imageDecode'), where('imageDecode'), bitmap(...args));
  const fetcher = window.fetch;
  window.fetch = (...args) => (add('fetch'), where('fetch'), fetcher(...args));
  // three.js tells its devtools about every scene. The game's is the one with the most in it.
  const scenes = [];
  window.__THREE_DEVTOOLS__ = new EventTarget();
  window.__THREE_DEVTOOLS__.addEventListener('observe', ({ detail }) => detail.isScene && scenes.push(detail));
  /** Runs `draw` and counts the local and world matrices of objects in the scene that it works out. */
  const matrices = (draw) => {
    const scene = scenes.reduce((a, b) => (b.children.length > a.children.length ? b : a));
    const local = new Set();
    const world = new Set();
    let objects = 0;
    scene.traverse((o) => (objects++, local.add(o.matrix), world.add(o.matrixWorld)));
    const M = Object.getPrototypeOf(scene.matrix);
    const { compose, multiplyMatrices } = M;
    M.compose = function (...args) {
      if (local.has(this)) add('localMatrices');
      return compose.apply(this, args);
    };
    M.multiplyMatrices = function (...args) {
      if (world.has(this)) add('worldMatrices');
      return multiplyMatrices.apply(this, args);
    };
    try {
      draw();
    } finally {
      Object.assign(M, { compose, multiplyMatrices });
    }
    return objects;
  };
  const sum = (map, of) => [...map.values()].reduce((a, v) => a + of(v), 0);
  window.__count = {
    matrices,
    watch: (on) => (watching = on),
    snapshot: () => ({ ...counts }),
    places: () => Object.entries(places).sort((a, b) => b[1] - a[1]),
    memory: () => ({
      textureMB: sum(textures, (e) => sum(e, (v) => v)) / 1e6,
      targetMB: sum(targets, (v) => v) / 1e6,
      bufferMB: sum(buffers, (v) => v) / 1e6,
      textures: textures.size,
      buffers: buffers.size,
    }),
  };
}

const minus = (a, b) => Object.fromEntries(Object.keys(a).map((k) => [k, a[k] - (b[k] ?? 0)]).filter(([, v]) => v));
const short = (counts) => Object.entries(counts).map(([k, v]) => `${k} ${/Bytes/.test(k) ? `${(v / 1e6).toFixed(2)} MB` : v}`).join(', ') || 'nothing';
const memory = (m) => `textures ${m.textureMB.toFixed(0)} MB, targets ${m.targetMB.toFixed(0)} MB, buffers ${m.bufferMB.toFixed(0)} MB (${m.textures} textures, ${m.buffers} buffers)`;

/** Leaves out the drawing itself, which takes seconds per picture on a processor. */
function skipDraws() {
  const GL = WebGL2RenderingContext.prototype;
  for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements', 'clear', 'blitFramebuffer', 'generateMipmap']) GL[name] = () => {};
}

/** This page makes a room and hosts it; players that Node moves along join in the cars of the others. */
async function openRoom(page, server) {
  const { Table, until } = await server.ssrLoadModule('/server/live/players.ts');
  const { defaultVehicleConfig, VEHICLE_MODELS } = await server.ssrLoadModule('/src/core/vehicleConfig.ts');
  // The room's seed is never the page's, so the page is loaded anew.
  const reloaded = page.waitForEvent('load', { timeout: 150_000 });
  await page.evaluate(({ track, weather }) => {
    const { online } = window.__game;
    online.create('p0', online.look('h7'), { track, weather, time: 'night', laps: 1, max: 8 });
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

await withGame({ width: Number(opt.width), height: Number(opt.height) }, async (context, base, server) => {
  // Before the counting, which then wraps the empty functions.
  if (SOFTWARE) await context.addInitScript(skipDraws);
  await context.addInitScript(instrument);
  await context.addInitScript(({ event, mode, view, track, weather, quality }) => {
    if (location.protocol !== 'http:') return;
    localStorage.setItem('nsr-preferences', JSON.stringify({ version: 2, quality, cameraView: view }));
    localStorage.setItem('nsr-save', JSON.stringify({ version: 7, reputation: 1000 }));
    if (mode !== 'online') sessionStorage.setItem('nsr-journey', JSON.stringify({ setup: { eventId: event, modeId: mode, trackId: track, difficultyId: null, condition: weather, time: null }, map: '', route: '', path: '' }));
  }, { ...opt, mode: opt.online ? 'online' : opt.mode });
  const page = await context.newPage();
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  let requests = [];
  page.on('request', (r) => /^https?:/.test(r.url()) && requests.push(r.url()));
  await page.goto(`${base}?${new URLSearchParams({ track: opt.track, weather: opt.weather, ...(opt.dynres === '0' ? { dynres: '0' } : {}) })}`);
  await page.waitForFunction(() => window.__game?.state.ready === true, null, { timeout: 150_000 });
  const table = opt.online ? await openRoom(page, server) : null;
  // The cars of the others are prepared once the room has named them.
  if (table) await page.waitForTimeout(3000);
  const count = () => page.evaluate(() => window.__count.snapshot());
  const loaded = await count();
  console.log(`${table ? `online on ${opt.track}, ${opt.players} players` : opt.event}, ${opt.weather}, ${opt.quality}, ${opt.view} view\nwhile loading: ${short(loaded)}\nheld after loading: ${memory(await page.evaluate(() => window.__count.memory()))}`);
  if (table) {
    table.ready();
    await page.evaluate(() => window.__game.online.ready(true));
    await page.waitForFunction(() => window.__game.online.view.phase === 'countdown');
  }
  // Without opponents there is no grid to wait on.
  else await page.waitForSelector('.grid-field li', { state: 'visible', timeout: 10_000 }).catch(() => {});
  await page.waitForTimeout(3000);
  const grid = await count();
  console.log(`on the grid (3 s): ${short(minus(grid, loaded))}`);
  requests = [];
  await page.evaluate(() => window.__count.watch(true));
  if (table) await page.evaluate(() => window.__game.drive(true));
  else {
    await page.keyboard.press('Enter');
    await page.waitForTimeout(100);
    await page.evaluate(() => {
      window.__game.stepTo(window.__game.state.time);
      window.__game.drive(true);
    });
  }
  let frames = 0;
  const worst = {};
  const times = [];
  let allocating = 0;
  let objects = 0;
  // A room goes by the clock, so its race is left to run as it is, without counting frame by frame.
  if (table) {
    await page.waitForFunction(() => window.__game.online.view.phase === 'results', null, { timeout: 600_000, polling: 1000 });
    console.log('race over, results in');
  }
  while (!table && frames < Number(opt.frames)) {
    const part = await page.evaluate(() => {
      let objects = 0;
      const worst = {};
      const times = [];
      let allocating = 0;
      let done = false;
      for (let i = 0; i < 300 && !done; i++) {
        const before = window.__count.snapshot();
        objects = window.__count.matrices(() => times.push(window.__game.bench(1).msMean));
        const after = window.__count.snapshot();
        for (const key in after) worst[key] = Math.max(worst[key] ?? 0, after[key] - (before[key] ?? 0));
        if (['createTexture', 'createBuffer', 'linkProgram', 'texAlloc', 'bufferData'].some((key) => (after[key] ?? 0) > (before[key] ?? 0))) allocating++;
        done = window.__game.state.mode === 'menu';
      }
      return { worst, times, allocating, done, objects, s: window.__game.state.position.s, mode: window.__game.state.mode };
    });
    // Time for the page to do what it does between frames.
    await page.waitForTimeout(20);
    frames += part.times.length;
    times.push(...part.times);
    allocating += part.allocating;
    objects = part.objects;
    for (const [k, v] of Object.entries(part.worst)) worst[k] = Math.max(worst[k] ?? 0, v);
    if (part.done) {
      console.log(`race over after ${frames} frames (${(frames / 60).toFixed(0)} s of driving)`);
      break;
    }
    if (frames % 3000 === 0) console.log(`  ${frames} frames, ${part.s.toFixed(0)} m, ${part.mode}`);
  }
  const race = minus(await count(), grid);
  times.sort((a, b) => a - b);
  console.log(`during the race${table ? '' : ` (${frames} frames)`}: ${short(race)}`);
  if (!table) {
    const each = (key, unit = 1) => ((race[key] ?? 0) / frames / unit).toFixed(1);
    console.log(`per frame: buffers ${each('bufferSub')} uploads ${each('bufferSubBytes', 1000)} KB, textures ${each('texUpload')} uploads ${each('texUploadBytes', 1000)} KB, matrices ${each('localMatrices')} local ${each('worldMatrices')} world (of ${objects} objects)`);
  }
  console.log(`network requests during the race: ${requests.length}${requests.length ? ` (${requests.slice(0, 5).join(' ')})` : ''}`);
  if (!table) {
    console.log(`most in one frame: ${short(Object.fromEntries(Object.entries(worst).filter(([, v]) => v)))}`);
    console.log(`frames that created or allocated anything: ${allocating}`);
    console.log(`frame ms (with read-back): median ${times[Math.floor(times.length / 2)].toFixed(1)}, p99 ${times[Math.floor(times.length * 0.99)].toFixed(1)}, longest ${times.at(-1).toFixed(1)}`);
  }
  console.log(`held after the race: ${memory(await page.evaluate(() => window.__count.memory()))}`);
  console.log((await page.evaluate(() => window.__count.places())).slice(0, 30).map(([place, n]) => `  ${n}x ${place}`).join('\n'));
  if (errors.length) console.log(`errors: ${[...new Set(errors)].join('\n')}`);
  table?.end();
});
process.exit(0);
