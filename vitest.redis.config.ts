import { defineConfig, type Plugin } from 'vitest/config';
import { EXPECT_OPTIONS, REDIS_TESTS, TEST_RESOLVE } from './vitest.config';

const REDIS_TEST_TIMEOUT_MS = 30_000;

const oneFileAtATime: Plugin = {
  name: 'redis-one-file-at-a-time',
  configureVitest({ project }) {
    project.config.maxWorkers = 1;
  },
};

export default defineConfig({
  plugins: [oneFileAtATime],
  resolve: TEST_RESOLVE,
  test: {
    name: 'redis',
    environment: 'node',
    globals: false,
    expect: EXPECT_OPTIONS,
    include: [REDIS_TESTS],
    exclude: ['**/node_modules/**', '**/.claude/**', '**/.worktrees/**', '.stryker-tmp/**'],
    globalSetup: ['./tests/redis/global-setup.ts', './tests/redis/database-claim.ts'],
    testTimeout: REDIS_TEST_TIMEOUT_MS,
    hookTimeout: REDIS_TEST_TIMEOUT_MS,
  },
});
