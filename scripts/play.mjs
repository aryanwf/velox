// npm run play: drives the live game with real key presses and checks how it responds.
import { mkdir } from 'node:fs/promises';
import { openGame, withGame } from './browser.mjs';

let failures = 0;
function check(label, ok, detail) {
  if (!ok) failures++;
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${label}  (${detail})`);
}

/** Title, map, route, start: Enter all the way takes the route that is on screen, and a free run rather than one of its races. */
async function begin(page) {
  for (let i = 0; i < 6 && (await page.evaluate(() => window.__game.state.mode)) !== 'playing'; i++) {
    await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.startsWith('Free run') && b.offsetParent)?.focus());
    await page.keyboard.press('Enter');
    await page.waitForTimeout(300);
  }
}

await mkdir('shots', { recursive: true });
await withGame({ width: 1920, height: 1080, headed: process.argv.includes('--headed') }, async (context, base) => {
  // Steering at a held speed, which passes through traffic: otherwise a car alongside decides the result.
  const steering = await openGame(context, base, { seed: '1', hud: '1', speed: '150' });
  if (steering.errors.length === 0) {
    const { page } = steering;
    const x = () => page.evaluate(() => window.__game.state.position.x);
    await begin(page);
    const steer = async (label, key, sign, slide) => {
      const before = await x();
      if (slide) await page.keyboard.down('Space');
      await page.keyboard.down(key);
      await page.waitForTimeout(500);
      await page.keyboard.up(key);
      if (slide) await page.keyboard.up('Space');
      // Not while the keys are down: a picture can take a second, and a longer pull ends at the barrier.
      if (slide) await page.screenshot({ path: 'shots/play-slide.png' });
      // The car first turns, or steps out with its tail, and then moves across the road.
      await page.waitForTimeout(1500);
      const after = await x();
      check(label, (after - before) * sign > 0.5, `x ${before.toFixed(2)} to ${after.toFixed(2)}`);
    };
    await steer('left arrow steers left', 'ArrowLeft', -1);
    await steer('right arrow steers right', 'ArrowRight', 1);
    await steer('Space and a direction slide across the road', 'ArrowLeft', -1, true);
  }
  check('steering runs without console errors', steering.errors.length === 0, steering.errors.join(' | ') || 'none');
  await steering.page.close();

  const { page, errors } = await openGame(context, base, { seed: '1', hud: '1' });
  const state = () => page.evaluate(() => window.__game.state);
  const hold = async (key, ms) => {
    await page.keyboard.down(key);
    await page.waitForTimeout(ms);
    const during = await state();
    await page.keyboard.up(key);
    return during;
  };

  if (errors.length === 0) {
    let before = await state();
    check('starts in the menu', before.mode === 'menu', before.mode);
    await begin(page);
    before = await state();
    check('Enter starts the game', before.mode === 'playing', before.mode);

    // Speed first, on the straight; after steering there may be a car in the way.
    let after = await hold('ArrowDown', 800);
    check('down arrow brakes', after.speedKmh < before.speedKmh - 20, `${before.speedKmh.toFixed(0)} to ${after.speedKmh.toFixed(0)} km/h`);
    before = await state();
    after = await hold('ArrowUp', 1500);
    check('up arrow accelerates', after.speedKmh > before.speedKmh + 8, `${before.speedKmh.toFixed(0)} to ${after.speedKmh.toFixed(0)} km/h`);
    await page.screenshot({ path: 'shots/play-live.png' });

    await page.keyboard.press('KeyP');
    await page.waitForTimeout(200);
    before = await state();
    await page.waitForTimeout(500);
    after = await state();
    check('P pauses', after.mode === 'paused' && after.position.s === before.position.s, `${after.mode}, moved ${(after.position.s - before.position.s).toFixed(2)} m`);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    after = await state();
    check('Escape resumes', after.mode === 'playing', after.mode);

    await page.keyboard.press('Digit0');
    await page.waitForTimeout(100);
    after = await state();
    check('number keys leave the final look alone', after.stage === 6 && !after.wiping, `stage ${after.stage}`);
    await page.evaluate(() => window.__game.setStage(0, true));
    await page.waitForTimeout(500);
    after = await state();
    check('setStage starts a wipe to stage 0', after.stage === 0 && after.wiping, `stage ${after.stage}, wiping ${after.wiping}`);
    await page.screenshot({ path: 'shots/play-wipe.png' });
    await page.waitForTimeout(1800);
    after = await state();
    check('the wipe finishes', !after.wiping, `wiping ${after.wiping}`);
    errors.push(...after.errors);

    const focused = () => page.evaluate(() => document.activeElement?.textContent ?? '');
    await page.keyboard.press('Escape');
    // The menu opens with the next frame.
    await page.waitForTimeout(200);
    await page.keyboard.press('ArrowUp');
    await page.waitForTimeout(100);
    const last = await focused();
    await page.keyboard.press('Enter');
    await page.waitForTimeout(200);
    const again = await focused();
    check('End run, by keyboard alone, leads to the results', last === 'End run' && again === 'Drive again', `${last}, then ${again}`);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(200);
    after = await state();
    check('Drive again starts a new run', after.mode === 'playing' && after.position.s < 60, `${after.mode} at ${after.position.s.toFixed(0)} m`);
  }

  // stepTo and restarts jump along the road. The picture must not depend on where the jump started.
  for (const [from, to] of [[12, 1], [5, 12]]) {
    const images = [];
    for (const start of [to, from]) {
      const frozen = await openGame(context, base, { seed: '1', stage: '6', autodrive: '1', hud: '0', t: String(start) });
      await frozen.page.evaluate((t) => window.__game.stepTo(t), to);
      images.push(await frozen.page.screenshot());
      errors.push(...frozen.errors);
      await frozen.page.close();
    }
    check(`stepTo from ${from} s to ${to} s matches a fresh start`, images[0].equals(images[1]), `PNG ${images.map((i) => i.length).join(' and ')} bytes`);
  }
  check('no console errors', errors.length === 0, [...new Set(errors)].join('; ') || 'none');
});
process.exit(failures > 0 ? 1 : 0);
