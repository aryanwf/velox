// node scripts/snow/look.mjs [--at 0,900,1900] [--size 720x1280] [--speed 130] [--quality high] [--name look] [--bench 1]
// One picture of the snow map per place, in metres from the start.
import { mkdir } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { openGame, withGame } from '../browser.mjs';

const text = (value) => ({ type: 'string', default: value });
const { values: opt } = parseArgs({
  options: { at: text('0'), size: text('720x1280'), speed: text('130'), quality: text('high'), name: text('look'), bench: text('0'), t: text('2'), query: text('') },
});
const [width, height] = opt.size.split('x').map(Number);
await mkdir('shots', { recursive: true });
let failed = false;
await withGame({ width, height }, async (context, base) => {
  for (const at of opt.at.split(',')) {
    const started = Date.now();
    const extra = Object.fromEntries(new URLSearchParams(opt.query));
    const { page, errors } = await openGame(context, base, { track: 'whitepine', start: at, t: opt.t, speed: opt.speed, autodrive: '1', hud: '0', quality: opt.quality, ...extra });
    if (errors.length === 0) {
      await page.screenshot({ path: `shots/${opt.name}-${at}.png`, timeout: 60_000 });
      const state = await page.evaluate(() => window.__game.state);
      console.log(`${at}: s=${state.position.s.toFixed(0)} x=${state.position.x.toFixed(1)} ${state.speedKmh.toFixed(0)} km/h, ${state.drawCalls} draws, ${state.triangles} tris, ${((Date.now() - started) / 1000).toFixed(0)} s`);
      if (opt.bench !== '0') console.log(await page.evaluate(() => (window.__game.bench(30), window.__game.bench(120))));
      errors.push(...(await page.evaluate(() => window.__game.state.errors)));
    }
    if (errors.length > 0) {
      failed = true;
      console.error([...new Set(errors)].map((e) => String(e).slice(0, 1500)).join('\n'));
    }
    await page.close();
  }
});
process.exit(failed ? 1 : 0);
