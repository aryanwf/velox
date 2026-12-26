// npm run shot -- --stage 0,6 --t 12 --size portrait [--seed 1] [--quality high] [--hud speed|1|0]
//                 [--wipe 0.5 --wipeFrom 0] [--name label] [--bench 1] [--live 5] [--headed 1]
import { mkdir } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const text = (value) => ({ type: 'string', default: value });
const { values: opt } = parseArgs({
  options: {
    stage: text('6'),
    t: text('12'),
    size: text('landscape'),
    seed: text('1'),
    quality: text('high'),
    hud: text('speed'),
    wipe: { type: 'string' },
    wipeFrom: { type: 'string' },
    name: { type: 'string' },
    bench: text('0'),
    live: text('0'),
    headed: text('0'),
  },
});

const stages = opt.stage === 'all' ? ['0', '1', '2', '3', '4', '5', '6'] : opt.stage.split(',');
const times = opt.t.split(',');
const SIZES = { landscape: '1920x1080', portrait: '1080x1920' };
const [width, height] = (SIZES[opt.size] ?? opt.size).split('x').map(Number);
if (!width || !height) throw new Error(`Bad --size ${opt.size}; use landscape, portrait or WIDTHxHEIGHT`);

const server = await createServer({ logLevel: 'error', server: { host: '127.0.0.1', port: 0, hmr: false } });
await server.listen();
const base = `http://127.0.0.1:${server.httpServer.address().port}/`;

// Installed Chrome in its new headless mode uses the GPU; Playwright's own headless shell does not.
const browser = await chromium.launch({
  channel: 'chrome',
  headless: opt.headed !== '1',
  args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--force_high_performance_gpu'],
});

let failed = false;
try {
  await mkdir('shots', { recursive: true });
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
  for (const t of times) {
    for (const stage of stages) {
      const page = await context.newPage();
      const errors = [];
      page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
      page.on('pageerror', (e) => errors.push(String(e)));
      const query = new URLSearchParams({ seed: opt.seed, stage, t, hud: opt.hud, quality: opt.quality, autodrive: '1' });
      if (opt.wipe !== undefined) query.set('wipe', opt.wipe);
      if (opt.wipeFrom !== undefined) query.set('wipeFrom', opt.wipeFrom);

      try {
        await page.goto(`${base}?${query}`);
        await page.waitForFunction(() => window.__game?.state.ready === true, null, { timeout: 90_000 });
        const label = opt.name ?? `s${opt.seed}-${width}x${height}${opt.wipe !== undefined ? `-wipe${opt.wipe}` : ''}`;
        const file = `shots/${label}-stage${stage}-t${t}.png`;
        await page.screenshot({ path: file, timeout: 90_000 });
        const state = await page.evaluate(() => window.__game.state);
        console.log(
          `${file}  ${state.speedKmh.toFixed(0)} km/h  s=${state.position.s.toFixed(1)}  ${state.drawCalls} draws  ` +
            `${state.triangles} tris  ${state.programs} programs`,
        );
        console.log(`GPU: ${state.gpu}`);
        if (/swiftshader|llvmpipe|basic render/i.test(state.gpu)) console.warn('WARNING: software rendering, not the real GPU');
        if (opt.bench !== '0') {
          const b = await page.evaluate(() => {
            window.__game.bench(60);
            return window.__game.bench(300);
          });
          console.log(`bench: mean ${b.msMean.toFixed(2)} ms, p95 ${b.msP95.toFixed(2)} ms over ${b.frames} frames`);
        }
        if (opt.live !== '0') {
          const live = await page.evaluate(async (seconds) => {
            window.__game.resume();
            const start = performance.now();
            let frames = 0;
            let worst = 0;
            let last = start;
            while (last - start < seconds * 1000) {
              const now = await new Promise(requestAnimationFrame);
              worst = Math.max(worst, now - last);
              last = now;
              frames++;
            }
            return { fps: (frames * 1000) / (last - start), worst };
          }, Number(opt.live));
          console.log(`live: ${live.fps.toFixed(1)} fps, longest frame ${live.worst.toFixed(1)} ms`);
        }
        errors.push(...(await page.evaluate(() => window.__game.state.errors)));
      } catch (error) {
        errors.push(String(error));
      }
      if (errors.length > 0) {
        failed = true;
        console.error(`stage ${stage}, t ${t}: ${errors.length} error(s)\n${[...new Set(errors)].join('\n')}`);
      }
      await page.close();
    }
  }
} finally {
  await browser.close();
  await server.close();
}
process.exit(failed ? 1 : 0);
