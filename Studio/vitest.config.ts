import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
    // Every test file shares one emulator; run them one after another.
    fileParallelism: false,
    testTimeout: 20000,
  },
});
