// @ts-check
import { existsSync, realpathSync, symlinkSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

delete process.env.VITEST_MAX_WORKERS;

const MODULES_DIRECTORY = 'node_modules';
const configPath = fileURLToPath(import.meta.url);
const buildCommand = [process.execPath, configPath]
  .map((argument) => argument.replaceAll(' ', '\\ '))
  .join(' ');

if (process.argv[1] === configPath && !existsSync(MODULES_DIRECTORY)) {
  const checkoutModules = realpathSync(new URL(MODULES_DIRECTORY, import.meta.url));
  symlinkSync(checkoutModules, MODULES_DIRECTORY, 'junction');
}

export const CONSTANT_ONLY_MODULES = [
  'features/ask/server/model.ts',
  'features/ask/wire/failure-reason.ts',
  'features/ask/wire/limits.ts',
  'features/ask/wire/pricing.ts',
  'features/ask/wire/result-key.ts',
  'features/ask/wire/types.ts',
  'features/measured/server/measured-cache-tags.ts',
  'lib/dom/breakpoint.ts',
  'lib/dom/events.ts',
  'lib/http/google-api.ts',
  'lib/http/http-status.ts',
  'lib/rate-limit/forget-limits.ts',
  'lib/redis/redis-env.ts',
];

export default {
  packageManager: 'pnpm',
  testRunner: 'vitest',
  plugins: [new URL('scripts/gates/mutation-changed-load-time.ts', import.meta.url).href],
  coverageAnalysis: 'perTest',
  vitest: { pool: 'forks' },
  dryRunTimeoutMinutes: 30,
  ignorePatterns: ['.claude/skills', '/.stryker-tmp', '/.stryker-changed-*'],
  symlinkNodeModules: false,
  disableTypeChecks: false,
  buildCommand,
  ignoreStatic: true,
  incremental: true,
  incrementalFile: '.stryker-incremental.json',
  mutate: [
    'app/api/**/*.ts',
    'lib/**/*.ts',
    'features/**/server/**/*.ts',
    'features/**/model/**/*.ts',
    'features/**/wire/**/*.ts',
    'features/ask/ui/conversation.client.ts',
    'features/ask/ui/forget-request.client.ts',
    'features/home/hero/ui/HeroBootAnimation/boot-animation.ts',
    'features/motion/ui/CRTOverlay/crt-effect-stepper.ts',
    'features/motion/ui/CRTOverlay/frame-governor.ts',
    'features/measured/ui/collect.client.ts',
    'features/measured/ui/report.client.ts',
    'evals/**/*.ts',
    '!evals/ask/runner.ts',
    '!evals/ask/report.ts',
    '!evals/ask/corpus.ts',
    '!evals/ask/calibration-corpus.ts',
    ...CONSTANT_ONLY_MODULES.map((file) => `!${file}`),
    '!**/*.test.*',
    '!**/*.spec.*',
    '!**/*.contract.ts',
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
