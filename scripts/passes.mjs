// node scripts/passes.mjs --at whitepine:1500:130,zugspitz:3000:200 [--quality high] [--frames 24] [--query a=b]
// Draw calls and triangles per pass, told apart by viewport, for a frozen still and as an average while driving.
import { parseArgs } from 'node:util';
import { openGame, withGame } from './browser.mjs';

const text = (value) => ({ type: 'string', default: value });
const { values: opt } = parseArgs({ options: { at: text('copperyard:205:200'), quality: text('high'), frames: text('24'), query: text('') } });

/** Runs in the page before the game: counts every draw call. */
function count() {
  const gl = WebGL2RenderingContext.prototype;
  let passes = {};
  let size = '';
  const add = (triangles) => {
    const pass = (passes[size] ??= { calls: 0, triangles: 0, big: {} });
    pass.calls++;
    pass.triangles += triangles;
    if (triangles > 20_000) pass.big[Math.round(triangles / 1000)] = (pass.big[Math.round(triangles / 1000)] ?? 0) + 1;
  };
  const wrap = (name, before) => {
    const original = gl[name];
    gl[name] = function (...a) {
      before.call(this, ...a);
      return original.apply(this, a);
    };
  };
  const each = (mode, n) => (mode === 4 ? n / 3 : mode === 5 || mode === 6 ? n - 2 : 0);
  wrap('viewport', (x, y, w, h) => (size = `${w}x${h}`));
  wrap('drawElements', (mode, n) => add(each(mode, n)));
  wrap('drawArrays', (mode, first, n) => add(each(mode, n)));
  wrap('drawElementsInstanced', (mode, n, type, offset, times) => add(each(mode, n) * times));
  wrap('drawArraysInstanced', (mode, first, n, times) => add(each(mode, n) * times));
  window.__passes = () => [passes, (passes = {})][0];
}

const show = (name, passes, frames) => {
  const rows = Object.entries(passes).map(([size, p]) => [size, p.calls / frames, p.triangles / frames, p.big]);
  const sum = (i) => rows.reduce((total, row) => total + row[i], 0);
  console.log(`${name}: ${sum(1).toFixed(0)} draws, ${(sum(2) / 1e6).toFixed(2)} M triangles`);
  for (const [size, calls, triangles, big] of rows.sort((a, b) => b[2] - a[2])) {
    if (triangles < 1000 && calls < 5) continue;
    const top = Object.entries(big).sort((a, b) => b[0] - a[0]).slice(0, 6).map(([k, n]) => `${k}k x${(n / frames).toFixed(1)}`);
    console.log(`  ${size.padEnd(10)} ${calls.toFixed(0).padStart(4)} draws ${(triangles / 1e6).toFixed(3)} M  ${top.join(', ')}`);
  }
};

await withGame({ width: 1920, height: 1080 }, async (context, base) => {
  await context.addInitScript(count);
  for (const at of opt.at.split(',')) {
    const [track, start, speed] = at.split(':');
    const query = Object.fromEntries(new URLSearchParams(opt.query));
    const { page, errors } = await openGame(context, base, { seed: '1', autodrive: '1', hud: '0', quality: opt.quality, t: '2', track, start, speed, ...query });
    if (errors.length === 0) {
      const { still, moving, times } = await page.evaluate((frames) => {
        const game = window.__game;
        window.__passes();
        game.stepTo(2.01);
        const still = window.__passes();
        const times = game.bench(60);
        window.__passes();
        game.bench(frames);
        return { still, moving: window.__passes(), times };
      }, Number(opt.frames));
      console.log(`${at} ${opt.quality}, mean ${times.msMean.toFixed(1)} ms, p95 ${times.msP95.toFixed(1)} ms`);
      show(' still', still, 1);
      show(' driving', moving, Number(opt.frames));
    }
    if (errors.length > 0) console.error([...new Set(errors)].map((e) => e.slice(0, 600)).join('\n'));
    await page.close();
  }
});
process.exit(0);
