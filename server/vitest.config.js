import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globalSetup: './tests/globalSetup.js',
    hookTimeout: 60_000,
    testTimeout: 15_000,
  },
});
