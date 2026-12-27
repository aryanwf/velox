// node scripts/live.mjs --at copperyard:205:200 [--quality ultra] [--size 3840x2160] [--seconds 25] [--query a=b]
// Drives in real time, with dynamic resolution at work, and lists every change of the scene's size with the frames around it.
import { parseArgs } from 'node:util';
import { openGame, withGame } from './browser.mjs';

const text = (value) => ({ type: 'string', default: value });
const { values: opt } = parseArgs({
  options: { at: text('copperyard:205:200'), quality: text('high'), size: text('1920x1080'), seconds: text('25'), query: text('') },
});
const [width, height] = opt.size.split('x').map(Number);

function watch() {
  const gl = WebGL2RenderingContext.prototype;
  const { viewport } = gl;
  const wide = window.innerWidth / window.innerHeight;
  let largest = 0;
  // The scene is the widest viewport with the shape of the page, apart from the canvas itself.
  gl.viewport = function (x, y, w, h) {
    if (this.getParameter(this.DRAW_FRAMEBUFFER_BINDING) && Math.abs(w / h - wide) < 0.01) largest = Math.max(largest, w);
    return viewport.call(this, x, y, w, h);
  };
  window.__scene = () => [largest, (largest = 0)][0];
}

await withGame({ width, height }, async (context, base) => {
  await context.addInitScript(watch);
  const [track, start, speed] = opt.at.split(':');
  const query = Object.fromEntries(new URLSearchParams(opt.query));
  for (const quality of opt.quality.split(',')) {
    const { page, errors } = await openGame(context, base, { seed: '1', autodrive: '1', hud: '0', quality, track, start, speed, ...query });
    const frames = await page.evaluate(async (seconds) => {
      const out = [];
      const begin = performance.now();
      for (let last = begin; last - begin < seconds * 1000; ) {
        const now = await new Promise(requestAnimationFrame);
        out.push([now - begin, now - last, window.__scene()]);
        last = now;
      }
      return out;
    }, Number(opt.seconds));
    const ms = frames.slice(60).map((f) => f[1]).sort((a, b) => a - b);
    const at = (p) => ms[Math.floor(ms.length * p)].toFixed(1);
    console.log(`${opt.at} ${quality} ${opt.size}: ${((ms.length * 1000) / ms.reduce((a, b) => a + b)).toFixed(1)} fps, median ${at(0.5)}, p95 ${at(0.95)}, p99 ${at(0.99)}, longest ${ms.at(-1).toFixed(1)} ms`);
    let size = 0;
    frames.forEach(([t, , w], i) => {
      if (w === 0 || w === size) return;
      if (size > 0) console.log(`  ${(t / 1000).toFixed(1)} s: ${size} to ${w} wide, frames ${frames.slice(Math.max(0, i - 2), i + 4).map((f) => f[1].toFixed(0)).join(' ')} ms`);
      size = w;
    });
    if (errors.length > 0) console.error([...new Set(errors)].map((e) => e.slice(0, 600)).join('\n'));
    await page.close();
  }
});
process.exit(0);
