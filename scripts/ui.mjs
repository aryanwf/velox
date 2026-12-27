// npm run ui -- "press:Enter wait:2500 shot:hud" [--size 1280x720] [--params "mock=1&quality=low"]
// Steps: press:KEY, hold:KEY, free:KEY, wait:MS, click:SELECTOR, eval:JS, shot:NAME.
import { mkdir } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { openGame, withGame } from './browser.mjs';

const { values: opt, positionals } = parseArgs({
  allowPositionals: true,
  options: { size: { type: 'string', default: '1920x1080' }, params: { type: 'string', default: '' }, calm: { type: 'boolean', default: false } },
});
let failed = false;
await mkdir('shots', { recursive: true });
const sizes = opt.size.split(',').map((size) => size.split('x').map(Number));
await withGame({ width: sizes[0][0], height: sizes[0][1] }, async (context, base) => {
  for (const [width, height] of sizes) {
    const { page, errors } = await openGame(context, base, new URLSearchParams(opt.params));
    await page.setViewportSize({ width, height });
    if (opt.calm) await page.emulateMedia({ reducedMotion: 'reduce' });
    for (const step of errors.length > 0 ? [] : positionals.join(' ').split(' ').filter(Boolean)) {
      const at = step.indexOf(':');
      const [verb, value] = [step.slice(0, at), step.slice(at + 1)];
      if (verb === 'wait') await page.waitForTimeout(Number(value));
      else if (verb === 'hold') await page.keyboard.down(value);
      else if (verb === 'free') await page.keyboard.up(value);
      else if (verb === 'click') await page.click(value.replaceAll('_', ' '), { timeout: 5000 });
      else if (verb === 'eval') console.log(await page.evaluate(value));
      else if (verb === 'shot') {
        await page.screenshot({ path: `shots/${value}-${width}x${height}.png` });
        console.log(`shots/${value}-${width}x${height}.png`);
      } else await page.keyboard.press(value);
    }
    if (errors.length > 0) {
      failed = true;
      console.error([...new Set(errors)].join('\n'));
    }
    await page.close();
  }
});
process.exit(failed ? 1 : 0);
