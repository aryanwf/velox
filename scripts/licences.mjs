// The licences of everything by others that a built game carries: the website and the release folder both use this list.
import { readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

/** Name to give each licence file, and where to read it. */
export function licenceFiles() {
  const folder = (path) => readdirSync(join(root, path), { recursive: true, encoding: 'utf8' }).sort();
  return [
    ['three.js.txt', join(root, 'node_modules', 'three', 'LICENSE')],
    ...folder('release/licences').map((file) => [file, join(root, 'release', 'licences', file)]),
    ...folder('src')
      .filter((file) => /(LICENSES\.md|OFL\.txt)$/.test(file))
      .map((file) => [relative('.', file).replaceAll(/[\\/]/g, '-'), join(root, 'src', file)]),
  ];
}
