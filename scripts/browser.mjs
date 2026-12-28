import { chromium } from 'playwright';
import { createServer, preview } from 'vite';

/**
 * NSR_SOFTWARE=1: for a machine without a graphics card. Playwright's Chromium draws on the processor, good for counts,
 * logic and single stills, never for frame times.
 */
export const SOFTWARE = process.env.NSR_SOFTWARE === '1';
export const BROWSER = SOFTWARE
  ? { channel: 'chromium', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }
  : { channel: 'chrome', args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--force_high_performance_gpu'] };

/** Answers the question that the loading page asks of a browser without a graphics chip: see src/core/noGpu.ts. */
export const answerNoGpu = (context) => context.addInitScript(() => {
  try {
    sessionStorage.setItem('nsr-no-gpu', 'script');
  } catch {
    // A blank page has no storage.
  }
});

/**
 * Starts a private server and installed Chrome, runs `use`, then always cleans up. `dist` is the folder of a production
 * build to serve instead of the sources: frame times of the dev server are several milliseconds too long.
 */
export async function withGame({ width, height, headed = false, dist }, use) {
  // Worktrees may share node_modules, where vite would keep its cache: two runs at once would spoil it for each other.
  const server = dist
    ? await preview({ logLevel: 'error', build: { outDir: dist }, preview: { host: '127.0.0.1', port: 0 } })
    : await createServer({ logLevel: 'error', cacheDir: 'shots/.vite', server: { host: '127.0.0.1', port: 0, hmr: false } });
  if (!dist) await server.listen();
  const base = `http://127.0.0.1:${server.httpServer.address().port}/`;
  let browser;
  try {
    // Installed Chrome in its new headless mode uses the GPU; Playwright's own headless shell does not.
    browser = await chromium.launch({ ...BROWSER, headless: !headed });
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1 });
    await answerNoGpu(context);
    await use(context, base, server);
  } finally {
    const limit = new Promise((resolve) => setTimeout(resolve, 15_000));
    await Promise.race([Promise.allSettled([browser?.close(), server.close()]), limit]);
  }
}

/** Opens the game and waits until it is ready. `errors` keeps filling while the page is open. */
export async function openGame(context, base, params) {
  const page = await context.newPage();
  const errors = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  try {
    await page.goto(`${base}?${new URLSearchParams(params)}`, { timeout: 90_000 });
    await page.waitForFunction(() => window.__game?.state.ready === true, null, { timeout: 90_000 });
  } catch (error) {
    errors.push(String(error));
  }
  return { page, errors };
}
