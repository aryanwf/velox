// node scripts/step-count.mjs [--track boulevard --weather rain --event boulevard-sprint --view cockpit --quality high] [--sharp]
// Makes the game lower and raise its resolution during a race, by telling its clock that frames are slow or fast, and
// counts what that creates on the graphics card: nothing, if all is well. Also switches "Resolution" to "Full" and back,
// and resizes the window while the resolution is low. With --sharp it plays as a made-up player with a mid-range card on
// Automatic quality, whose picture starts at 75 % per side: there the switch may allocate buffers of the other size, but
// build no shader. Run from the root of the checkout to be measured. NSR_SOFTWARE=1 runs it without a graphics card:
// nothing is drawn, but everything is allocated as usual. Exits with 1 when a step or the switch created anything that it
// should not, or when the size drawn at did not go where the clock should have driven it.
import { parseArgs } from 'node:util';
import { SOFTWARE, withGame } from './browser.mjs';

const text = (value) => ({ type: 'string', default: value });
const { values: opt } = parseArgs({
  options: {
    track: text('boulevard'), weather: text('rain'), event: text('boulevard-sprint'), view: text('cockpit'), quality: text('high'),
    width: text('1920'), height: text('1080'), sharp: { type: 'boolean', default: false },
  },
});
/** What the three levels draw at, per side of the canvas, on a window that is not smaller than 1080p. */
const BASE = { low: 0.7, medium: 0.85, high: 1, ultra: 1.2 };

/** Leaves out the drawing itself, which takes seconds per picture on a processor. */
function skipDraws() {
  const GL = WebGL2RenderingContext.prototype;
  for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements', 'clear', 'blitFramebuffer', 'generateMipmap']) GL[name] = () => {};
}

/** Runs in the page before the game: a common laptop with a mid-range card, and no sign of a script. */
function madeUpPlayer() {
  const GL = WebGL2RenderingContext.prototype;
  const original = GL.getParameter;
  // UNMASKED_RENDERER_WEBGL
  GL.getParameter = function (name) {
    return name === 0x9246 ? 'ANGLE (NVIDIA, NVIDIA GeForce GTX 1650 Direct3D11 vs_5_0 ps_5_0, D3D11)' : original.call(this, name);
  };
  for (const [name, value] of [['webdriver', false], ['hardwareConcurrency', 8], ['deviceMemory', 8]]) Object.defineProperty(Navigator.prototype, name, { get: () => value, configurable: true });
}

/** Runs in the page before the game. */
function instrument() {
  const counts = {};
  const add = (key) => (counts[key] = (counts[key] ?? 0) + 1);
  const GL = WebGL2RenderingContext.prototype;
  const wrap = (name, after) => {
    const original = GL[name];
    GL[name] = function (...args) {
      const result = original.apply(this, args);
      after.call(this, args, result);
      return result;
    };
  };
  for (const name of ['createTexture', 'createFramebuffer', 'createRenderbuffer', 'createProgram', 'compileShader', 'linkProgram']) wrap(name, () => add(name));

  // Bytes of every texture and renderbuffer, and which of them are drawn into.
  const textures = new Map();
  const renderbuffers = new Map();
  const drawnInto = new Set();
  const BYTES = new Map([[0x8058, 4], [0x8c43, 4], [0x881a, 8], [0x8814, 16], [0x822f, 4], [0x81a6, 4], [0x8cac, 4], [0x88f0, 4], [0x81a5, 2]]);
  const boundTexture = (gl, target) => gl.getParameter(target === gl.TEXTURE_2D ? gl.TEXTURE_BINDING_2D : gl.TEXTURE_BINDING_CUBE_MAP);
  // Textures made with texImage, as render targets are: their sizes, and which have mipmaps.
  const loose = new Map();
  const mipped = new Set();
  wrap('texStorage2D', function ([target, levels, format, w, h]) {
    add('storage');
    if (!BYTES.has(format)) return;
    let bytes = 0;
    for (let i = 0; i < levels; i++) bytes += Math.max(1, w >> i) * Math.max(1, h >> i) * BYTES.get(format);
    textures.set(boundTexture(this, target), bytes * (target === this.TEXTURE_CUBE_MAP ? 6 : 1));
  });
  for (const name of ['texStorage3D', 'texImage3D']) wrap(name, () => add('storage'));
  wrap('texImage2D', function (args) {
    add('storage');
    const [target, level, format, w, h] = args;
    if (args.length < 9 || level !== 0 || !BYTES.has(format)) return;
    const cube = target !== this.TEXTURE_2D;
    const texture = boundTexture(this, cube ? this.TEXTURE_CUBE_MAP : target);
    const faces = loose.get(texture)?.faces ?? new Map();
    faces.set(target, w * h * BYTES.get(format));
    loose.set(texture, { faces });
    textures.set(texture, sum([...faces.values()]) * 1e6 * (mipped.has(texture) ? 4 / 3 : 1));
  });
  // The first mipmaps of such a texture are allocated here.
  wrap('generateMipmap', function ([target]) {
    const texture = boundTexture(this, target);
    if (!loose.has(texture) || mipped.has(texture)) return;
    mipped.add(texture);
    add('storage');
    textures.set(texture, textures.get(texture) * (4 / 3));
  });
  for (const [name, samplesAt] of [['renderbufferStorage', -1], ['renderbufferStorageMultisample', 1]]) {
    wrap(name, function (args) {
      add('storage');
      const [format, w, h] = args.slice(-3);
      renderbuffers.set(this.getParameter(this.RENDERBUFFER_BINDING), w * h * (BYTES.get(format) ?? 4) * Math.max(1, samplesAt < 0 ? 1 : args[samplesAt]));
    });
  }
  wrap('framebufferTexture2D', ([, , , texture]) => texture && drawnInto.add(texture));
  wrap('deleteTexture', ([t]) => (add('deleted'), textures.delete(t), drawnInto.delete(t)));
  wrap('deleteRenderbuffer', ([r]) => (add('deleted'), renderbuffers.delete(r)));
  wrap('deleteFramebuffer', () => add('deleted'));

  // The picture's size: that of the last thing drawn into a buffer before something is drawn to the canvas.
  let last = [0, 0];
  let drawn = [0, 0];
  for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) {
    wrap(name, function () {
      if (this.getParameter(this.DRAW_FRAMEBUFFER_BINDING)) last = this.getParameter(this.VIEWPORT).slice(2);
      else drawn = [...last];
    });
  }

  const sum = (values) => values.reduce((a, b) => a + b, 0) / 1e6;
  window.__steps = {
    counts: () => ({ ...counts }),
    drawn: () => drawn.join('x'),
    memory: () => {
      const targets = sum([...drawnInto].map((t) => textures.get(t) ?? 0));
      return { buffers: targets + sum([...renderbuffers.values()]), samples: sum([...renderbuffers.values()]) };
    },
  };
}

const minus = (a, b) => Object.fromEntries(Object.keys(a).map((k) => [k, a[k] - (b[k] ?? 0)]).filter(([, v]) => v));
const short = (counts) => Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(', ') || 'nothing';
const memory = ({ buffers, samples }) => `${buffers.toFixed(1)} MB (${samples.toFixed(1)} MB of them samples)`;

let failed = false;

await withGame({ width: Number(opt.width), height: Number(opt.height) }, async (context, base) => {
  // Before the counting, which then wraps the empty functions.
  if (SOFTWARE) await context.addInitScript(skipDraws);
  await context.addInitScript(instrument);
  if (opt.sharp) await context.addInitScript(madeUpPlayer);
  await context.addInitScript(({ event, view, track, weather, quality, sharp }) => {
    if (location.protocol !== 'http:') return;
    localStorage.setItem('nsr-preferences', JSON.stringify({ version: 2, quality, qualityAuto: sharp, cameraView: view }));
    localStorage.setItem('nsr-save', JSON.stringify({ version: 7, reputation: 1000 }));
    sessionStorage.setItem('nsr-journey', JSON.stringify({ setup: { eventId: event, modeId: 'race', trackId: track, difficultyId: null, condition: weather, time: null }, map: '', route: '', path: '' }));
  }, opt);
  const page = await context.newPage();
  page.setDefaultTimeout(600_000);
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  // A quality in the address is not Automatic.
  await page.goto(`${base}?${new URLSearchParams({ track: opt.track, weather: opt.weather, ...(opt.sharp ? {} : { quality: opt.quality }) })}`);
  await page.waitForFunction(() => window.__game?.state.ready === true, null, { timeout: 300_000 });
  await page.waitForSelector('.grid-field li', { state: 'visible', timeout: 10_000 }).catch(() => {});
  await page.keyboard.press('Enter');
  await page.waitForTimeout(500);
  await page.evaluate(() => {
    // From here on only the frames asked for below are drawn, and the clock says what they took.
    window.requestAnimationFrame = () => 0;
    let now = performance.now();
    performance.now = () => now;
    window.__game.stepTo(window.__game.state.time);
    window.__game.drive(true);
    /**
     * Draws up to `most` frames that each take `ms` at the width `full`, and less with fewer pixels, or 16 ms each when
     * `ms` is 0. Once the picture has the width `until`, `more` further frames let the governor settle there.
     */
    window.__frames = (most, ms, full, until, more = 0) => {
      const seen = [];
      let left = null;
      if (ms) {
        // A gap as after a hidden tab: fast frames that are still gathered would make the first slow ones look quicker.
        now += 3000;
        window.__game.bench(1);
      }
      for (let i = 0; i < most && left !== 0; i++) {
        const width = Number(window.__steps.drawn().split('x')[0]);
        // Slow frames that shrink with the picture, so that the governor finds that lowering it helps.
        now += ms ? ms * (width && full ? (width / full) ** 2 : 1) : 16;
        window.__game.bench(1);
        const size = window.__steps.drawn();
        if (seen.at(-1) !== size) seen.push(size);
        if (left !== null) left--;
        else if (until && Math.abs(Number(size.split('x')[0]) - until) <= 1) left = more;
      }
      return seen;
    };
    window.__frames(120, 0);
  });

  const counts = () => page.evaluate(() => window.__steps.counts());
  const held = () => page.evaluate(() => window.__steps.memory());
  const full = await page.evaluate(() => window.__steps.drawn());
  const canvas = () => page.evaluate(() => document.querySelector('#view').width);
  const quality = opt.sharp ? 'Automatic, mid-range card' : opt.quality;
  console.log(`${opt.event}, ${opt.weather}, ${quality}, ${opt.view} view, window ${opt.width}x${opt.height}, drawn at ${full}`);
  console.log(`buffers drawn into at full: ${memory(await held())}`);

  const fullWidth = Number(full.split('x')[0]);
  /** Width at the lowest of the governor's steps: a share of the start, but not below half of the canvas. */
  const lowest = (width, across) => Math.round(Math.max(Math.min(width, across * 0.5), width * 0.56));
  const across = await canvas();
  const low = (width) => lowest(width, across);

  /** `width` is what the picture must have when the phase ends. `may` says what may be created: nothing, unless it says. */
  async function phase(name, run, width, may = () => false) {
    const before = await counts();
    const sizes = await run();
    const made = minus(await counts(), before);
    console.log(`${name}: ${sizes.join(' ')}\n  created: ${short(made)}`);
    if (Object.keys(made).some((kind) => !may(kind))) failed = true;
    if (!(Math.abs(Number(sizes.at(-1).split('x')[0]) - width) <= 1)) {
      console.log(`  NOT REACHED: should have ended ${width} wide`);
      failed = true;
    }
  }
  const frames = (...args) => page.evaluate((args) => window.__frames(...args), args);
  // The governor leaves alone what is no slower than it has put up with before: every slow phase takes twice as long.
  let slowMs = 30;
  const slow = (name, width) => phase(name, () => frames(3000, (slowMs *= 2), width, low(width), 60), low(width));
  // A raise is on trial for some seconds: the frames after the last one see it through.
  const fast = (name, width) => phase(name, () => frames(30_000, 0, width, width, 400), width);

  for (const round of [1, 2]) {
    await slow(`slow frames ${round}`, fullWidth);
    console.log(`  buffers drawn into at the lowest step: ${memory(await held())}`);
    await fast(`fast frames ${round}`, fullWidth);
  }

  await slow('slow frames, then the switch', fullWidth);
  await page.keyboard.press('Escape');
  await frames(5, 0);
  await page.getByRole('button', { name: 'Settings' }).click();
  const choice = page.locator('[aria-label^="Resolution:"]');
  // With the cap, "Full" is another size of buffers, which a menu may allocate. No shader may be built.
  const allowed = opt.sharp ? (kind) => !['createProgram', 'compileShader', 'linkProgram'].includes(kind) : undefined;
  const flip = async () => {
    await choice.click();
    const sizes = await frames(5, 0);
    console.log(`  the settings say: ${await choice.getAttribute('aria-label')}`);
    return sizes;
  };
  const unlimited = Math.round(across * BASE[opt.sharp ? 'high' : opt.quality]);
  await phase('"Resolution" set to Full', flip, opt.sharp ? unlimited : fullWidth, allowed);
  await phase('"Resolution" set to Automatic', flip, low(fullWidth), allowed);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await frames(60, 0);

  // A new size of the window has to allocate; the steps after it must not.
  const resized = Math.round(fullWidth * 0.8);
  const lowResized = lowest(resized, across * 0.8);
  await phase('window resized while low', async () => {
    await page.setViewportSize({ width: Math.round(Number(opt.width) * 0.8), height: Math.round(Number(opt.height) * 0.8) });
    await page.waitForTimeout(500);
    return frames(120, 0);
  }, lowResized, () => true);
  console.log(`buffers drawn into after the resize: ${memory(await held())}`);
  await fast('fast frames after the resize', resized);
  await phase('slow frames after the resize', () => frames(3000, (slowMs *= 2), resized, lowResized, 60), lowResized);
  await fast('fast frames after that', resized);
  if (errors.length) console.log(`errors: ${[...new Set(errors)].join('\n')}`);
  if (errors.length) failed = true;
});
console.log(failed ? 'FAILED: something was created, a size was not reached, or there were errors' : `ok: every step was taken; no step created anything, and the switch ${opt.sharp ? 'built no shader' : 'created nothing'}`);
process.exit(failed ? 1 : 0);
