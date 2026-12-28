// node scripts/step-count.mjs [--track boulevard --weather rain --event boulevard-sprint --view cockpit --quality high]
// Makes the game lower and raise its resolution during a race, by telling its clock that frames are slow or fast, and
// counts what that creates on the graphics card: nothing, if all is well. Also switches "Adjust resolution" off and on,
// and resizes the window while the resolution is low. Run from the root of the checkout to be measured. NSR_SOFTWARE=1
// runs it without a graphics card: nothing is drawn, but everything is allocated as usual. Exits with 1 when a step or
// the switch created anything, or when the size drawn at did not go where the clock should have driven it.
import { parseArgs } from 'node:util';
import { SOFTWARE, withGame } from './browser.mjs';

const text = (value) => ({ type: 'string', default: value });
const { values: opt } = parseArgs({
  options: {
    track: text('boulevard'), weather: text('rain'), event: text('boulevard-sprint'), view: text('cockpit'), quality: text('high'),
    width: text('1920'), height: text('1080'),
  },
});

/** Leaves out the drawing itself, which takes seconds per picture on a processor. */
function skipDraws() {
  const GL = WebGL2RenderingContext.prototype;
  for (const name of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements', 'clear', 'blitFramebuffer', 'generateMipmap']) GL[name] = () => {};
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
  await context.addInitScript(({ event, view, track, weather, quality }) => {
    if (location.protocol !== 'http:') return;
    localStorage.setItem('nsr-preferences', JSON.stringify({ version: 2, quality, cameraView: view }));
    localStorage.setItem('nsr-save', JSON.stringify({ version: 7, reputation: 1000 }));
    sessionStorage.setItem('nsr-journey', JSON.stringify({ setup: { eventId: event, modeId: 'race', trackId: track, difficultyId: null, condition: weather, time: null }, map: '', route: '', path: '' }));
  }, opt);
  const page = await context.newPage();
  page.setDefaultTimeout(600_000);
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${base}?${new URLSearchParams({ track: opt.track, weather: opt.weather, quality: opt.quality })}`);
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
  console.log(`${opt.event}, ${opt.weather}, ${opt.quality}, ${opt.view} view, window ${opt.width}x${opt.height}, drawn at ${full}`);
  console.log(`buffers drawn into at full: ${memory(await held())}`);

  const fullWidth = Number(full.split('x')[0]);
  /** Width at the lowest of the governor's steps. */
  const low = (width) => Math.round(width * 0.56);

  /** `width` is what the picture must have when the phase ends. */
  async function phase(name, run, width, mustBeFree = true) {
    const before = await counts();
    const sizes = await run();
    const made = minus(await counts(), before);
    console.log(`${name}: ${sizes.join(' ')}\n  created: ${short(made)}`);
    if (mustBeFree && Object.keys(made).length) failed = true;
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
  const toggle = page.locator('[aria-label^="Adjust resolution"]');
  await phase('"Adjust resolution" off', async () => (await toggle.click(), frames(5, 0)), fullWidth);
  await phase('"Adjust resolution" on', async () => (await toggle.click(), frames(5, 0)), low(fullWidth));
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await frames(60, 0);

  // A new size of the window has to allocate; the steps after it must not.
  const resized = Math.round(fullWidth * 0.8);
  await phase('window resized while low', async () => {
    await page.setViewportSize({ width: Math.round(Number(opt.width) * 0.8), height: Math.round(Number(opt.height) * 0.8) });
    await page.waitForTimeout(500);
    return frames(120, 0);
  }, low(resized), false);
  console.log(`buffers drawn into after the resize: ${memory(await held())}`);
  await fast('fast frames after the resize', resized);
  await slow('slow frames after the resize', resized);
  await fast('fast frames after that', resized);
  if (errors.length) console.log(`errors: ${[...new Set(errors)].join('\n')}`);
  if (errors.length) failed = true;
});
console.log(failed ? 'FAILED: something was created, a size was not reached, or there were errors' : 'ok: every step was taken, and neither a step nor the switch created anything');
process.exit(failed ? 1 : 0);
