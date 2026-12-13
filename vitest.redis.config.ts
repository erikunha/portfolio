import { defineConfig } from 'vitest/config';
import { REDIS_TESTS, TEST_RESOLVE } from './vitest.config';

const REDIS_TEST_TIMEOUT_MS = 30_000;

export default defineConfig({
  resolve: TEST_RESOLVE,
  test: {
    name: 'redis',
    environment: 'node',
    globals: false,
    include: [REDIS_TESTS],
    exclude: ['**/node_modules/**', '**/.claude/**', '**/.worktrees/**'],
    globalSetup: ['./tests/redis/global-setup.ts'],
    fileParallelism: false,
    testTimeout: REDIS_TEST_TIMEOUT_MS,
  },
});
