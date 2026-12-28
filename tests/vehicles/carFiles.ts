import { readFile } from 'node:fs/promises';
import type { Group } from 'three';
import { vi } from 'vitest';

/**
 * Stands in for three's GLTFLoader in Node, for `vi.mock`: it reads the game's own files from the disk, so that tests
 * work on the real shapes.
 */
export async function loaderFromDisk() {
  vi.stubGlobal('self', globalThis);
  const { GLTFLoader } = await vi.importActual<typeof import('three/examples/jsm/loaders/GLTFLoader.js')>('three/examples/jsm/loaders/GLTFLoader.js');
  return {
    GLTFLoader: class extends GLTFLoader {
      override async loadAsync(url: string) {
        const file = await readFile(new URL(`../../${url.replace(/^\/|\?.*$/g, '')}`, import.meta.url));
        return this.parseAsync(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer, '') as Promise<{ scene: Group }> as never;
      }
    },
  };
}
