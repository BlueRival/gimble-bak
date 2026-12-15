import { defineConfig } from 'vitest/config';

export default defineConfig({
  cacheDir: '.cache/vite',
  test: {
    include: ['packages/*/test/{unit,contract}/**/*.test.ts', 'eslint-rules/**/*.test.mjs', 'scripts/**/*.test.mjs'],
    environment: 'node',
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary'],
      include: ['packages/*/src/**'],
      thresholds: { lines: 90, branches: 90 },
    },
  },
});
