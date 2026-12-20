import { defineConfig } from 'vitest/config';

export default defineConfig({
  cacheDir: '.cache/vite',
  // Packages import each other by their published names; tsconfig.dev.json points those names at the sources.
  resolve: { tsconfigPaths: true },
  test: {
    include: ['packages/*/test/{unit,contract}/**/*.test.ts', 'eslint-rules/**/*.test.mjs', 'scripts/**/*.test.mjs'],
    environment: 'node',
    isolate: false,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary'],
      include: ['packages/*/src/**'],
      thresholds: { lines: 90, branches: 90 },
    },
  },
});
