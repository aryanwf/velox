// npm run release: the finished game in a folder that starts with a double-click, without Node. Nothing is uploaded.
import { execFileSync } from 'node:child_process';
import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { build } from 'vite';

const out = join('dist-release', 'Neon Street Racer');
const game = join(out, 'game');

/** Text that only the development build may contain. */
const DEVELOPMENT = ['__game', 'nsr-tune'];
/** What must not leave this computer, in any file: folders of whoever builds it, access tokens and private keys. */
const PRIVATE = [/[A-Za-z]:[\\/]+Users[\\/]+[\w.-]+/i, /\/(?:home|Users)\/[\w.-]+\//, /\bgh[pousr]_[A-Za-z0-9]{30,}/, /github_pat_\w{20,}/, /-----BEGIN [A-Z ]*PRIVATE KEY/];

async function files(folder) {
  const entries = await readdir(folder, { recursive: true, withFileTypes: true });
  return entries.filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name));
}

execFileSync(process.execPath, [join('node_modules', 'typescript', 'bin', 'tsc'), '--noEmit'], { stdio: 'inherit' });
await rm(out, { recursive: true, force: true });
await build({ logLevel: 'warn', build: { outDir: game, emptyOutDir: true } });

const { version } = JSON.parse(await readFile('package.json', 'utf8'));
let commit = '';
try {
  commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
} catch {
  // Built from a download without history.
}
await mkdir(join(out, 'server'), { recursive: true });
await cp(join('release', 'serve.ps1'), join(out, 'server', 'serve.ps1'));
await writeFile(join(out, 'server', 'version.txt'), `${version}${commit && `-${commit}`}\n`);
// cmd.exe and Notepad of older Windows versions want CRLF.
for (const name of ['Start game.cmd', 'README.txt']) {
  await writeFile(join(out, name), (await readFile(join('release', name), 'utf8')).replace(/\r?\n/g, '\r\n'));
}

const licences = join(out, 'licences');
await mkdir(licences, { recursive: true });
await cp(join('node_modules', 'three', 'LICENSE'), join(licences, 'three.js.txt'));
await cp(join('release', 'licences'), licences, { recursive: true });
for (const file of await files('src')) {
  if (!/(LICENSES\.md|OFL\.txt)$/.test(file)) continue;
  await cp(file, join(licences, relative('src', file).replaceAll(/[\\/]/g, '-')));
}

const leaks = [];
let bytes = 0;
const all = await files(out);
for (const file of all) {
  bytes += (await stat(file)).size;
  // As bytes, so that notes inside models and pictures are found as well.
  const raw = await readFile(file, 'latin1');
  for (const pattern of PRIVATE) if (pattern.test(raw)) leaks.push(`${relative(out, file)}: ${pattern.exec(raw)[0].slice(0, 24)}`);
  if (file.endsWith('.map') || (/\.(js|css)$/.test(file) && raw.includes('sourceMappingURL='))) leaks.push(`${relative(out, file)}: source map`);
  if (!file.endsWith('.js')) continue;
  if (/mock/.test(file)) leaks.push(relative(out, file));
  const code = await readFile(file, 'utf8');
  for (const text of DEVELOPMENT) if (code.includes(text)) leaks.push(`${relative(out, file)}: ${text}`);
}
if (leaks.length > 0) {
  console.error(`This must not be in the release:\n${leaks.join('\n')}`);
  process.exit(1);
}
console.log(`${out}: ${all.length} files, ${(bytes / 1e6).toFixed(1)} MB, version ${version}${commit && `-${commit}`}`);
