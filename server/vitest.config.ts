import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    // The SDK-contract probes include one that waits for an SDK retry window.
    testTimeout: 15_000,
  },
});
