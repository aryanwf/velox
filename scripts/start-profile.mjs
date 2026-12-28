// node scripts/start-profile.mjs <folder with a build> [runs] [label] [track]: where the time goes until the first picture, cold and warm.
import { execSync } from 'node:child_process';
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { preview } from 'vite';
import { answerNoGpu } from './browser.mjs';

const [folder, runs = '1', label = folder, track = 'boulevard'] = process.argv.slice(2);
const report = `start-${label.replace(/\W+/g, '-')}.txt`;
writeFileSync(report, '');
const say = (text) => { appendFileSync(report, `${text}\n`); console.log(text); };
const load = () => {
  try {
    return execSync('pwsh -NoProfile -Command "$c=(Get-Counter \'\\Processor(_Total)\\% Processor Time\' -SampleInterval 1 -MaxSamples 3).CounterSamples.CookedValue | Measure-Object -Average; \'{0:0} % CPU, {1:0.0} GB free\' -f $c.Average, ((Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory/1MB)"', { encoding: 'utf8' }).trim();
  } catch {
    return 'unknown';
  }
};
const server = await preview({ logLevel: 'error', build: { outDir: folder }, preview: { host: '127.0.0.1', port: 0 } });
const base = server.resolvedUrls.local[0];
const args = ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--force_high_performance_gpu'];

async function visit(context, kind, detail) {
  const before = load();
  const page = await context.newPage();
  await page.addInitScript(() => {
    window.steps = [];
    let last = '';
    new MutationObserver(() => {
      const text = document.querySelector('#boot [role="status"]')?.textContent ?? '';
      if (text && text !== last) window.steps.push([(last = text), performance.now()]);
      if (document.querySelector('#boot[data-done]') && !window.done) {
        window.done = -1;
        requestAnimationFrame(() => requestAnimationFrame(() => (window.done = performance.now())));
      }
    }).observe(document, { subtree: true, childList: true, characterData: true, attributes: true });
  });
  const cdp = await context.newCDPSession(page);
  await cdp.send('Performance.enable', { timeDomain: 'threadTicks' });
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: 1000 });
  await cdp.send('Profiler.start');
  await page.goto(`${base}?track=${track}`);
  await page.waitForFunction(() => window.done > 0, null, { timeout: 150_000, polling: 500 });
  const { profile } = await cdp.send('Profiler.stop');
  const { steps, done, files } = await page.evaluate(() => ({
    steps: window.steps, done: window.done,
    files: performance.getEntriesByType('resource').map((e) => ({ name: e.name.split('/').pop(), end: e.responseEnd, size: e.decodedBodySize })),
  }));
  const metrics = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
  say(`\n${kind}: first picture after ${(done / 1000).toFixed(1)} s   (before: ${before})`);
  say(`  last file arrived at ${(Math.max(...files.filter((f) => f.end < done).map((f) => f.end)) / 1000).toFixed(1)} s, ${files.length} files, ${(files.reduce((a, f) => a + f.size, 0) / 1e6).toFixed(0)} MB`);
  steps.push(['(picture)', done]);
  say(`  steps: 0 to ${(steps[0][1] / 1000).toFixed(1)} ${steps.slice(0, -1).map(([name, at], i) => `| ${name} ${((steps[i + 1][1] - at) / 1000).toFixed(1)}`).join(' ')}`);
  say(`  main thread, processor time: ${(metrics.TaskDuration ?? 0).toFixed(1)} s in tasks, of which script ${(metrics.ScriptDuration ?? 0).toFixed(1)} s`);
  if (!detail) return page.close();
  // Self time per function, and the time below functions of our own.
  const nodes = new Map(profile.nodes.map((n) => [n.id, n]));
  const parent = new Map();
  for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id);
  const self = new Map();
  const within = new Map();
  profile.samples.forEach((id, i) => {
    const ms = (profile.timeDeltas[i + 1] ?? 0) / 1000;
    const { functionName, url } = nodes.get(id).callFrame;
    const name = functionName || '(anonymous)';
    self.set(name, (self.get(name) ?? 0) + ms);
    const seen = new Set();
    for (let at = id; at !== undefined; at = parent.get(at)) {
      const frame = nodes.get(at).callFrame;
      const key = `${frame.functionName || `(line ${frame.lineNumber})`} ${frame.url ? frame.url.split('/').pop().split('-')[0] : ''}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (frame.url || url) within.set(key, (within.get(key) ?? 0) + ms);
    }
  });
  const top = (map, n) => [...map].sort((a, b) => b[1] - a[1]).slice(0, n).map(([name, ms]) => `    ${(ms / 1000).toFixed(2).padStart(6)} s  ${name}`).join('\n');
  say(`  by function, own time:\n${top(self, 28)}\n  by function, everything below it included:\n${top(within, 48)}`);
  await page.close();
}

for (let run = 0; run < Number(runs); run++) {
  const profile = mkdtempSync(join(tmpdir(), 'nsr-start-'));
  const launch = async () => {
    const context = await chromium.launchPersistentContext(profile, { channel: 'chrome', headless: true, viewport: { width: 1920, height: 1080 }, args });
    await answerNoGpu(context);
    return context;
  };
  // Cold: an empty profile, so neither files nor shaders are known.
  let context = await launch();
  await visit(context, `cold ${run + 1}`, run === 0);
  await context.close();
  context = await launch();
  await visit(context, `warm ${run + 1}`, run === 0);
  await context.close();
  rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
}
say(`\nafterwards: ${load()}`);
process.exit(0);
