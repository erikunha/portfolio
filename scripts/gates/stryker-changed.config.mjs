import { writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { commonTokens, declareClassPlugin, PluginKind, tokens } from '@stryker-mutator/api/plugin';
import base from '../../stryker.config.mjs';
import { literalGlob } from './literal-glob.mjs';

const REPORTER = 'changed-mutation-plan';
const SCORE_TABLE_REPORTER = 'clear-text';
const POLICY_TEST_DIRECTORIES = ['/__tests__/meta', '/__tests__/ci', '/scripts/__tests__'];
const LINE_RANGE = /^[1-9]\d*-[1-9]\d*$/;
const directory = process.env.STRYKER_CHANGED_RUN_DIR;
const selected = process.env.STRYKER_CHANGED_FILES;
const sandbox = process.env.STRYKER_CHANGED_SANDBOX;
const lines = process.env.STRYKER_CHANGED_LINES;
const tests = process.env.STRYKER_CHANGED_TESTS;

if (!directory || !selected || !sandbox) {
  throw new Error('Run this configuration with check:mutation-changed.');
}

const files = JSON.parse(selected);

if (lines && !(LINE_RANGE.test(lines) && files.length === 1)) {
  throw new Error('STRYKER_CHANGED_LINES takes one first-last line range for exactly one file.');
}

const range = lines ? `:${lines}` : '';

const namedTests = tests ? JSON.parse(tests) : [];
const namedTestsAlone = namedTests.length
  ? ['**/*.test.*', ...namedTests.map((test) => `!${literalGlob(test)}`)]
  : [];

class ChangedMutationPlanReporter {
  static inject = tokens(commonTokens.fileDescriptions);
  files;
  mutants;

  constructor(fileDescriptions) {
    this.files = Object.entries(fileDescriptions)
      .filter(([, { mutate }]) => mutate !== false)
      .map(([file]) => relative(process.cwd(), file).split(sep).join('/'));
  }

  onMutationTestingPlanReady({ mutantPlans }) {
    this.mutants = mutantPlans.map(({ mutant: { fileName, id } }) => ({
      file: relative(process.cwd(), fileName).split(sep).join('/'),
      id,
    }));
  }

  onMutationTestReportReady() {
    if (this.mutants) {
      writeFileSync(
        join(directory, 'mutation-plan.json'),
        JSON.stringify({
          files: this.files,
          mutants: this.mutants,
        }),
      );
    }
  }
}

export const strykerPlugins = [
  declareClassPlugin(PluginKind.Reporter, REPORTER, ChangedMutationPlanReporter),
];

export default {
  ...base,
  plugins: [...base.plugins, import.meta.url],
  reporters: [...base.reporters.filter((name) => name !== SCORE_TABLE_REPORTER), REPORTER],
  mutate: files.map((file) => literalGlob(file) + range),
  vitest: { ...base.vitest, related: false },
  incremental: false,
  tempDirName: sandbox,
  cleanTempDir: 'always',
  ignorePatterns: [
    ...base.ignorePatterns,
    ...POLICY_TEST_DIRECTORIES,
    base.jsonReporter.fileName,
    base.htmlReporter.fileName,
    ...namedTestsAlone,
  ],
  ...(namedTests.length ? { ignoreStatic: false } : {}),
  jsonReporter: { fileName: join(directory, base.jsonReporter.fileName) },
  htmlReporter: { fileName: join(directory, base.htmlReporter.fileName) },
};
