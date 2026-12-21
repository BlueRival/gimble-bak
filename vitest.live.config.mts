import { defineConfig } from 'vitest/config';

// The live tests: each connector's test/live/ files, run against a vendor sandbox by `npm run test:live`. Never part
// of `npm test` or CI.
export default defineConfig({
  cacheDir: '.cache/vite',
  resolve: { tsconfigPaths: true },
  test: {
    include: ['packages/*/test/live/**/*.test.ts'],
    environment: 'node',
    // A live run waits for the CRM, which can take minutes.
    testTimeout: 30 * 60 * 1000,
  },
});
