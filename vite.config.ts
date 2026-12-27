import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { licenceFiles } from './scripts/licences.mjs';

/** What the game downloads before it starts: every such file under src/. */
const GRAPHICS = /\.(glb|webp|ktx2|bin)$/;
const FILES_ID = '\0game-files';

/** The module `virtual:game-files`: address, size and content hash of each of those files, for src/core/download.ts. */
function gameFiles(): Plugin {
  const src = fileURLToPath(new URL('./src', import.meta.url));
  return {
    name: 'nsr-game-files',
    resolveId: (id) => (id === 'virtual:game-files' ? FILES_ID : null),
    load(id) {
      if (id !== FILES_ID) return null;
      const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((file) => GRAPHICS.test(file)).map((file) => file.replaceAll('\\', '/')).sort();
      const entries = files.map((file, i) => {
        const data = readFileSync(join(src, file));
        this.addWatchFile(join(src, file));
        return `[u${i}, ${data.length}, '${createHash('sha256').update(data).digest('hex').slice(0, 12)}']`;
      });
      return `${files.map((file, i) => `import u${i} from '/src/${file}?url';`).join('\n')}\nexport default [\n${entries.join(',\n')}\n];`;
    },
    configureServer(server) {
      // Sizes and hashes have to follow the files.
      const renew = (file: string) => {
        const module = GRAPHICS.test(file) && server.moduleGraph.getModuleById(FILES_ID);
        if (module) server.moduleGraph.invalidateModule(module);
      };
      server.watcher.on('change', renew).on('add', renew).on('unlink', renew);
    },
  };
}

/** `licences.txt` beside the built game: what others made, under what terms. The title screen links to it. */
function licences(): Plugin {
  const text = () => licenceFiles().map(([name, path]) => `---- ${name} ----\n\n${readFileSync(path, 'utf8').trim()}\n`).join('\n');
  return {
    name: 'nsr-licences',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'licences.txt', source: text() });
    },
    configureServer(server) {
      server.middlewares.use('/licences.txt', (_request, response) => {
        response.setHeader('Content-Type', 'text/plain; charset=utf-8');
        response.end(text());
      });
    },
  };
}

/** The git commit of the source, so that a benchmark result says which game it measured. */
function commit(): string {
  try {
    const cwd = fileURLToPath(new URL('.', import.meta.url));
    return execFileSync('git', ['rev-parse', '--short=7', 'HEAD'], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || 'unknown';
  } catch {
    return 'unknown';
  }
}

export default defineConfig({
  base: './',
  define: { __VELOX_COMMIT__: JSON.stringify(commit()) },
  plugins: [gameFiles(), licences()],
  server: { host: '127.0.0.1', port: 5173 },
  build: { target: 'es2023', chunkSizeWarningLimit: 1500 },
  // The simulation tests are heavy; on a busy laptop they need far more than the default 5 s.
  test: { environment: 'node', testTimeout: 30_000, include: ['tests/**/*.test.ts'] },
});
