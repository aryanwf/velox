// node tools/showroom.mjs <name> "yaw,pitch,distance[;tyres:rally[;hatch[;snow]]]" ... : the car in the garage, one image per view, in shots/
import { mkdir } from 'node:fs/promises';
import { openGame, withGame } from '../scripts/browser.mjs';

const [name, ...views] = process.argv.slice(2);
await mkdir('shots', { recursive: true });
let failed = false;
await withGame({ width: 1280, height: 720 }, async (context, base) => {
  for (const [i, view] of views.entries()) {
    const [garage, parts = '', car = '', snow = ''] = view.split(';');
    const { page, errors } = await openGame(context, base, { seed: 1, stage: 6, t: 1, hud: 0, garage, parts, car, snow });
    if (errors.length === 0) await page.screenshot({ path: `shots/${name}-${i}.png`, timeout: 60_000 });
    else failed = true;
    console.log(`shots/${name}-${i}.png`, view, errors.join('\n') || 'ok');
    await page.close();
  }
});
process.exit(failed ? 1 : 0);
