// @ts-check
import { existsSync, realpathSync, symlinkSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const MODULES_DIRECTORY = 'node_modules';
const configPath = fileURLToPath(import.meta.url);
const buildCommand = [process.execPath, configPath]
  .map((argument) => argument.replaceAll(' ', '\\ '))
  .join(' ');

if (process.argv[1] === configPath && !existsSync(MODULES_DIRECTORY)) {
  const checkoutModules = realpathSync(new URL(MODULES_DIRECTORY, import.meta.url));
  symlinkSync(checkoutModules, MODULES_DIRECTORY, 'junction');
}

export default {
  packageManager: 'pnpm',
  testRunner: 'vitest',
  plugins: ['@stryker-mutator/vitest-runner'],
  coverageAnalysis: 'perTest',
  vitest: { pool: 'forks' },
  dryRunTimeoutMinutes: 30,
  ignorePatterns: ['.claude/skills', '/.stryker-tmp', '/.stryker-changed-*'],
  symlinkNodeModules: false,
  buildCommand,
  ignoreStatic: true,
  incremental: true,
  incrementalFile: '.stryker-incremental.json',
  mutate: [
    'app/api/**/*.ts',
    'lib/**/*.ts',
    'features/*/server/**/*.ts',
    'features/*/model/**/*.ts',
    'features/*/wire/**/*.ts',
    'features/ask/ui/conversation.client.ts',
    'features/ask/ui/forget-request.client.ts',
    'evals/**/*.ts',
    '!evals/ask/runner.ts',
    '!evals/ask/report.ts',
    '!evals/ask/corpus.ts',
    '!evals/ask/calibration-corpus.ts',
    '!**/*.test.*',
    '!**/*.spec.*',
    '!**/index.ts',
    '!design-system/dist/**',
  ],
  thresholds: {
    high: 80,
    low: 65,
    break: 65,
  },
  reporters: ['html', 'clear-text', 'json'],
  htmlReporter: { fileName: 'mutation-report.html' },
  jsonReporter: { fileName: 'mutation-report.json' },
  timeoutMS: 10000,
  timeoutFactor: 2,
};
