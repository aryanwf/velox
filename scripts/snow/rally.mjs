// node scripts/snow/rally.mjs [--size 720x1280] [--name rally]
// Goes through the menus to the Frozen Lake rally in the rally hatch, and takes pictures of the grid and of the start.
import { mkdir } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { openGame, withGame } from '../browser.mjs';

const text = (value) => ({ type: 'string', default: value });
const { values: opt } = parseArgs({ options: { size: text('720x1280'), name: text('rally'), quality: text('high') } });
const [width, height] = opt.size.split('x').map(Number);
await mkdir('shots', { recursive: true });
let failed = true;
await withGame({ width, height }, async (context, base) => {
  // A save that owns the hatch and may enter the event.
  await context.addInitScript(() => {
    if (!localStorage.getItem('nsr-save')) localStorage.setItem('nsr-save', JSON.stringify({ version: 5, model: 'hatch', cars: { hatch: {} }, reputation: 5000, credits: 50000 }));
  });
  const { page, errors } = await openGame(context, base, { quality: opt.quality });
  const shot = (name) => page.screenshot({ path: `shots/${opt.name}-${name}.png` });
  const click = async (words) => {
    await page.locator('#ui button:visible').filter({ hasText: words }).first().click({ timeout: 8000 });
    await page.waitForTimeout(600);
  };
  try {
    await page.waitForTimeout(1200);
    await click(/^(Race|Drive)/);
    await click(/Snow rally/);
    await click(/Frozen Lake rally/);
    await shot('setup');
    await Promise.all([page.waitForURL(/track=whitepine/, { timeout: 60_000 }), click(/^To the grid/)]);
    await page.waitForFunction(() => window.__game?.state.ready === true, null, { timeout: 90_000 });
    await page.waitForTimeout(2500);
    await shot('grid');
    if (await page.locator('#ui button:visible').filter({ hasText: /^Start/ }).count()) await click(/^Start/);
    await page.keyboard.down('ArrowUp');
    for (let i = 1; i <= 7; i++) {
      await page.waitForTimeout(1300);
      await shot(`race${i}`);
      const { position, speedKmh, mode } = await page.evaluate(() => window.__game.state);
      console.log(`race${i}: ${mode} s=${position.s.toFixed(0)} x=${position.x.toFixed(1)} ${speedKmh.toFixed(0)} km/h`);
    }
    failed = false;
  } catch (error) {
    console.log(String(error).slice(0, 500));
    await shot('fail');
  }
  if (errors.length > 0) {
    failed = true;
    console.log([...new Set(errors)].join('\n').slice(0, 900));
  }
});
process.exit(failed ? 1 : 0);
