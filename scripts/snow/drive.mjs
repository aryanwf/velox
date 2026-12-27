// node scripts/snow/drive.mjs [--size 720x1280] [--shots 300,1500] [--limit 400] [--bench 0,1500] [--query a=b]
// Lets the game drive the whole snow stage with its real physics, in steps of simulated time, and reports how it went.
// --bench instead measures frames in motion, and takes a picture after them, at these places, at 1920x1080 unless --size is given.
import { mkdir } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { openGame, withGame } from '../browser.mjs';

const text = (value) => ({ type: 'string', default: value });
const { values: opt } = parseArgs({
  options: { size: { type: 'string' }, shots: text(''), limit: text('400'), bench: { type: 'string' }, query: text(''), name: text('drive') },
});
const list = (value) => (value ? value.split(',').map(Number) : []);
const [width, height] = (opt.size ?? (opt.bench ? '1920x1080' : '720x1280')).split('x').map(Number);
const base_ = { track: 'whitepine', autodrive: '1', hud: '0', quality: 'high', ...Object.fromEntries(new URLSearchParams(opt.query)) };
let failed = false;
const report = (errors) => {
  if (errors.length === 0) return;
  failed = true;
  console.error([...new Set(errors)].map((e) => String(e).slice(0, 800)).join('\n'));
};
await mkdir('shots', { recursive: true });
await withGame({ width, height }, async (context, base) => {
  for (const at of list(opt.bench)) {
    const { page, errors } = await openGame(context, base, { ...base_, start: at, t: '2' });
    if (errors.length === 0) {
      const { b, s } = await page.evaluate(() => {
        window.__game.bench(60);
        return { b: window.__game.bench(180), s: window.__game.state };
      });
      console.log(`${at}: mean ${b.msMean.toFixed(1)} ms, p95 ${b.msP95.toFixed(1)} ms, ${s.drawCalls} draws, ${(s.triangles / 1e6).toFixed(2)} M tris, at s=${s.position.s.toFixed(0)}`);
    }
    if (errors.length === 0) await page.screenshot({ path: `shots/${opt.name}-bench-${at}.png` });
    report(errors);
    await page.close();
  }
  if (opt.bench) return;
  const { page, errors } = await openGame(context, base, { ...base_, t: '0' });
  const shots = list(opt.shots);
  let last = { s: 0, t: 0 };
  let stuck = 0;
  for (let t = 1; t <= Number(opt.limit) && errors.length === 0; t++) {
    const state = await page.evaluate((to) => {
      const { position, speedKmh, crashes, errors, traffic } = window.__game.stepTo(to);
      const near = traffic.map((c) => ({ ds: c.s - position.s, dx: c.x - position.x })).sort((a, b) => Math.hypot(a.ds, a.dx) - Math.hypot(b.ds, b.dx))[0];
      return { ...position, v: speedKmh, crashes, errors, near };
    }, t);
    errors.push(...state.errors);
    if (state.crashes > (last.crashes ?? 0)) {
      const { ds, dx } = state.near ?? { ds: NaN, dx: NaN };
      console.log(`crash before ${t} s: s=${state.s.toFixed(0)} x=${state.x.toFixed(1)} ${state.v.toFixed(0)} km/h; nearest car ${ds.toFixed(0)} m ahead, ${dx.toFixed(1)} m to the side`);
    }
    if (t % 5 === 0) console.log(`${t} s: s=${state.s.toFixed(0)} x=${state.x.toFixed(1)} ${state.v.toFixed(0)} km/h, ${state.crashes} crashes`);
    if (shots.length > 0 && state.s >= shots[0]) await page.screenshot({ path: `shots/${opt.name}-${shots.shift()}.png` });
    stuck = state.s - last.s < 0.5 ? stuck + 1 : 0;
    last = state;
    if (stuck > 12) {
      console.log(`stuck at s=${state.s.toFixed(0)} x=${state.x.toFixed(1)}`);
      failed = true;
      break;
    }
    if (state.s > 3900) {
      console.log(`finished in ${t} s`);
      break;
    }
  }
  report(errors);
});
process.exit(failed ? 1 : 0);
