import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: './',
  server: { host: '127.0.0.1', port: 5173 },
  build: { target: 'es2023', chunkSizeWarningLimit: 1500 },
  // The simulation tests are heavy; on a busy laptop they need far more than the default 5 s.
  test: { environment: 'node', testTimeout: 30_000, include: ['tests/**/*.test.ts'] },
});
