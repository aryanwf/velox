// npm run shot -- --stage 0,6 --t 12 --size portrait [--seed 1] [--quality high] [--hud speed|1|0]
//                 [--wipe 0.5 --wipeFrom 0] [--speed 200] [--track proving --start 240] [--name label] [--bench 1] [--live 5] [--headed 1]
import { mkdir } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { openGame, withGame } from './browser.mjs';

const text = (value) => ({ type: 'string', default: value });
const { values: opt } = parseArgs({
  options: {
    stage: text('6'),
    t: text('12'),
    size: text('landscape'),
    seed: text('1'),
    quality: text('high'),
    hud: text('speed'),
    speed: { type: 'string' },
    track: { type: 'string' },
    start: { type: 'string' },
    wipe: { type: 'string' },
    wipeFrom: { type: 'string' },
    name: { type: 'string' },
    bench: text('0'),
    live: text('0'),
    headed: text('0'),
  },
});

const stages = opt.stage === 'all' ? ['0', '1', '2', '3', '4', '5', '6'] : opt.stage.split(',');
const SIZES = { landscape: '1920x1080', portrait: '1080x1920' };
const [width, height] = (SIZES[opt.size] ?? opt.size).split('x').map(Number);
if (!width || !height) throw new Error(`Bad --size ${opt.size}; use landscape, portrait or WIDTHxHEIGHT`);

const started = Date.now();
let failed = false;
let gpu = '';

async function capture(context, base, stage, t) {
  const params = { seed: opt.seed, stage, t, hud: opt.hud, quality: opt.quality, autodrive: '1' };
  if (opt.speed !== undefined) params.speed = opt.speed;
  if (opt.track !== undefined) params.track = opt.track;
  if (opt.start !== undefined) params.start = opt.start;
  if (opt.wipe !== undefined) params.wipe = opt.wipe;
  if (opt.wipeFrom !== undefined) params.wipeFrom = opt.wipeFrom;
  const { page, errors } = await openGame(context, base, params);
  try {
    if (errors.length > 0) return errors;
    const label = opt.name ?? `s${opt.seed}-${width}x${height}${opt.wipe !== undefined ? `-wipe${opt.wipe}` : ''}`;
    const file = `shots/${label}-stage${stage}-t${t}.png`;
    await page.screenshot({ path: file, timeout: 90_000 });
    const state = await page.evaluate(() => window.__game.state);
    console.log(
      `${file}  ${state.speedKmh.toFixed(0)} km/h  s=${state.position.s.toFixed(1)}  ${state.drawCalls} draws  ` +
        `${state.triangles} tris  ${state.programs} programs`,
    );
    if (state.gpu !== gpu) {
      gpu = state.gpu;
      console.log(`GPU: ${gpu}`);
      if (/swiftshader|llvmpipe|basic render/i.test(gpu)) console.warn('WARNING: software rendering, not the real GPU');
    }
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
      console.log(`live: ${live.fps.toFixed(1)} fps (capped by the display refresh rate), longest frame ${live.worst.toFixed(1)} ms`);
    }
    errors.push(...(await page.evaluate(() => window.__game.state.errors)));
  } catch (error) {
    errors.push(String(error));
  } finally {
    await page.close();
  }
  return errors;
}

await mkdir('shots', { recursive: true });
await withGame({ width, height, headed: opt.headed === '1' }, async (context, base) => {
  for (const t of opt.t.split(',')) {
    for (const stage of stages) {
      const errors = await capture(context, base, stage, t);
      if (errors.length === 0) continue;
      failed = true;
      console.error(`stage ${stage}, t ${t}: ${errors.length} error(s)\n${[...new Set(errors)].join('\n')}`);
    }
  }
});
console.log(`done in ${((Date.now() - started) / 1000).toFixed(0)} s`);
process.exit(failed ? 1 : 0);
