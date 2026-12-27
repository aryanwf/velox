import { openGame, withGame } from './browser.mjs';
// node scripts/frames.mjs copperyard 205 200 high,ultra [300] [a=b]
// Times every frame of a drive in simulated time, and says where the slow ones were.
const [, , track, start, speed, presets = 'high', n = '300', extra = ''] = process.argv;
await withGame({ width: 1920, height: 1080 }, async (c, b) => {
  for (const quality of presets.split(',')) {
    const { page, errors } = await openGame(c, b, { seed: '1', autodrive: '1', hud: '0', track, start, speed, quality, t: '1', ...Object.fromEntries(new URLSearchParams(extra)) });
    const r = await page.evaluate((n) => {
      const g = window.__game; g.bench(40);
      const out = [];
      for (let i = 0; i < n; i++) { const m = g.bench(1).msMean; const s = g.state; out.push([m, s.position.s, s.drawCalls, s.textures, s.programs, performance.memory?.usedJSHeapSize ?? 0]); }
      return { out, tris: g.state.triangles };
    }, Number(n));
    const ms = r.out.map((o) => o[0]).sort((a, b) => a - b);
    const q = (p) => ms[Math.floor(ms.length * p)].toFixed(1);
    console.log(`${quality}: mean ${(ms.reduce((a, b) => a + b) / ms.length).toFixed(2)} median ${q(0.5)} p95 ${q(0.95)} p99 ${q(0.99)} max ${ms.at(-1).toFixed(1)}  s ${r.out[0][1].toFixed(0)}..${r.out.at(-1)[1].toFixed(0)} draws ${r.out.at(-1)[2]} tris ${r.tris} programs ${r.out[0][4]}..${r.out.at(-1)[4]} textures ${r.out[0][3]}..${r.out.at(-1)[3]}`);
    const limit = Number(q(0.5)) * 1.6;
    console.log('  spikes: ' + r.out.map((o, i) => [i, o, r.out[i - 1]]).filter(([, o]) => o[0] > limit).slice(0, 16).map(([i, o, p]) => `#${i} ${o[0].toFixed(0)}ms s=${o[1].toFixed(0)}${p && Math.floor(o[1] / 64) !== Math.floor(p[1] / 64) ? ' CHUNK' : ''}${p && o[5] < p[5] - 1e6 ? ' GC' : ''}`).join('; '));
    if (errors.length) console.log(errors.slice(0, 2).join('\n').slice(0, 600));
    await page.close();
  }
});
process.exit(0);
