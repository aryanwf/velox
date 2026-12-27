// npm run test:live (in server/). Runs with the game's Vitest; wrangler is installed here.
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  root: fileURLToPath(new URL('..', import.meta.url)),
  // One server at a time: the files share its port and the machine.
  test: { environment: 'node', include: ['live/**/*.test.ts'], fileParallelism: false, testTimeout: 120_000, maxWorkers: 2 },
});
