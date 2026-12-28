import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runnerImport, type Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { licenceFiles } from './scripts/licences.mjs';

/** What the game downloads before it starts: every such file under src/. */
const GRAPHICS = /\.(glb|webp|ktx2|bin)$/;
const FILES_ID = '\0game-files';

/**
 * The module `virtual:game-files`: address, size and content hash of each of those files, for src/core/download.ts.
 * The build adds a file of racing lines for every track and names it in `lines`; the development server has none.
 */
function gameFiles(): Plugin {
  const src = fileURLToPath(new URL('./src', import.meta.url));
  const entry = (url: string, data: Uint8Array) => `[${url}, ${data.length}, '${createHash('sha256').update(data).digest('hex').slice(0, 12)}']`;
  let building = false;
  return {
    name: 'nsr-game-files',
    configResolved(config) {
      building = config.command === 'build';
    },
    resolveId: (id) => (id === 'virtual:game-files' ? FILES_ID : null),
    async load(id) {
      if (id !== FILES_ID) return null;
      const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((file) => GRAPHICS.test(file)).map((file) => file.replaceAll('\\', '/')).sort();
      const imports = files.map((file, i) => `import u${i} from '/src/${file}?url';`);
      const entries = files.map((file, i) => {
        this.addWatchFile(join(src, file));
        return entry(`u${i}`, readFileSync(join(src, file)));
      });
      const lines: string[] = [];
      if (building) {
        // Run through vite here, not imported above: the game's sources would become part of this configuration.
        const load = async <T>(file: string) => (await runnerImport<T>(join(src, file), { configFile: false, logLevel: 'error' })).module;
        const { bakeLines } = await load<typeof import('./src/core/bakedLines')>('core/bakedLines.ts');
        const { TRACKS, loadTrack } = await load<typeof import('./src/core/tracks')>('core/tracks.ts');
        for (const track of Object.keys(TRACKS)) {
          const data = bakeLines(loadTrack(track));
          const url = `import.meta.ROLLUP_FILE_URL_${this.emitFile({ type: 'asset', name: `line-${track}.bin`, source: data })}`;
          entries.push(entry(url, data));
          lines.push(`'${track}': ${url}`);
        }
      }
      return `${imports.join('\n')}\nexport default [\n${entries.join(',\n')}\n];\nexport const lines = {${lines.join(', ')}};`;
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

/**
 * Whether the built game keeps a copy of its page and code that opens without a connection. false takes that copy away
 * from every player again, with the next release: see docs/DEVELOPMENT.md. VELOX_OFFLINE=on or off says otherwise for one
 * build.
 */
const OFFLINE_COPY = true;
const offlineCopyWanted = offlineSwitch(process.env.VELOX_OFFLINE);

function offlineSwitch(value: string | undefined): boolean {
  if (!value) return OFFLINE_COPY;
  if (['on', 'true', '1'].includes(value)) return true;
  if (['off', 'false', '0'].includes(value)) return false;
  throw new Error(`VELOX_OFFLINE=${value}: say on or off`);
}

/**
 * Writes `sw.js`: src/core/offlineWorker.js with every file of the build but the graphics and licences.txt, each with its
 * hash; or src/core/offlineRemoval.js. The page is given the name of the build, a hash over all of that.
 */
function offlineCopy(wanted: boolean): Plugin {
  const worker = fileURLToPath(new URL(wanted ? './src/core/offlineWorker.js' : './src/core/offlineRemoval.js', import.meta.url));
  const sha256 = (data: string | Uint8Array) => createHash('sha256').update(data).digest('hex');
  return {
    name: 'nsr-offline-copy',
    apply: 'build',
    writeBundle: {
      // After everything else, so that the files are as they will be served.
      order: 'post',
      handler({ dir }, bundle) {
        const source = readFileSync(worker, 'utf8');
        if (!wanted) return writeFileSync(join(dir!, 'sw.js'), source);
        const files = Object.keys(bundle)
          .filter((file) => file !== 'index.html' && file !== 'licences.txt' && !GRAPHICS.test(file))
          .sort()
          .map((file) => [file, sha256(readFileSync(join(dir!, file)))] as const);
        const page = readFileSync(join(dir!, 'index.html'), 'utf8');
        const id = sha256(JSON.stringify([source, page, files])).slice(0, 16);
        const named = page.replace('<meta charset="utf-8" />', `$&\n    <meta name="velox-build" content="${id}" />`);
        if (named === page) throw new Error('index.html has no place for the name of the build');
        writeFileSync(join(dir!, 'index.html'), named);
        writeFileSync(join(dir!, 'sw.js'), source.replace("'__ID__'", `'${id}'`).replace('__FILES__', JSON.stringify([['./', sha256(named)], ...files])));
      },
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
  define: { __VELOX_COMMIT__: JSON.stringify(commit()), __VELOX_OFFLINE__: JSON.stringify(offlineCopyWanted) },
  plugins: [gameFiles(), licences(), offlineCopy(offlineCopyWanted)],
  server: { host: '127.0.0.1', port: 5173 },
  build: { target: 'es2023', chunkSizeWarningLimit: 1500 },
  // The simulation tests are heavy; on a busy laptop they need far more than the default 5 s.
  test: { environment: 'node', testTimeout: 30_000, include: ['tests/**/*.test.ts'] },
});
