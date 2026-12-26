import { fileURLToPath } from 'node:url';
import { literalGlob } from './scripts/gates/literal-glob.mjs';
import base from './stryker.config.mjs';

const selected = process.env.STRYKER_COMPARE_FILES;
const report = process.env.STRYKER_COMPARE_REPORT;
const sandbox = process.env.STRYKER_COMPARE_SANDBOX;
const concurrency = process.env.STRYKER_COMPARE_CONCURRENCY;

if (!selected || !report || !sandbox) {
  throw new Error('Run this configuration with mutants:compare.');
}

const measuredRunner = new URL('./scripts/gates/stryker-measured-runner.ts', import.meta.url);

export default {
  ...base,
  testRunner: 'vitest-measured',
  plugins: [fileURLToPath(measuredRunner)],
  mutate: JSON.parse(selected).map(literalGlob),
  incremental: false,
  force: true,
  ignoreStatic: false,
  thresholds: { ...base.thresholds, break: null },
  reporters: ['progress-append-only', 'json'],
  jsonReporter: { fileName: report },
  tempDirName: sandbox,
  ...(concurrency && { concurrency: Number(concurrency) }),
  cleanTempDir: 'always',
  ignorePatterns: [...base.ignorePatterns, base.jsonReporter.fileName, base.htmlReporter.fileName],
};
