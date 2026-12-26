import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const SUBPROCESS_TEST_TIMEOUT_MS = 180_000;
const STRYKER = join(
  dirname(createRequire(import.meta.url).resolve('@stryker-mutator/core/package.json')),
  'bin/stryker.js',
);
const BASE_CONFIG = pathToFileURL(
  fileURLToPath(new URL('../../stryker.config.mjs', import.meta.url)),
).href;
const CONFIG = `import base from ${JSON.stringify(BASE_CONFIG)};
export default {
  ...base,
  mutate: ['src/*.js'],
  incremental: false,
  concurrency: 1,
  reporters: ['json'],
  jsonReporter: { fileName: 'report.json' },
  thresholds: { ...base.thresholds, break: null },
};`;

const PROJECT: Record<string, string> = {
  'package.json': '{ "type": "module" }',
  'vitest.config.js': "export default { test: { globals: true, include: ['tests/*.test.js'] } };",
  'stryker.config.mjs': CONFIG,
  'src/label.js':
    "export const LABEL = 'ready';\nexport function greet() {\n  return 'hello';\n}\nexport const MODE = globalThis.UNSET ? 'on' : 'off';\n",
  'src/unloaded.js': "export const NAME = 'name';\n",
  'src/deep.js': "export const DEPTH = 'deep';\n",
  'src/consumer.js':
    "export { DEPTH } from './deep.js';\nexport { greet, LABEL } from './label.js';\n",
  'tests/own.test.js': `import { LABEL } from '../src/label.js';
import { NAME } from '../src/unloaded.js';
it('names its constants', () => {
  expect([LABEL, NAME]).toEqual(['ready', 'name']);
});
`,
  'tests/consumer.test.js': `it('passes the values on', async () => {
  const { DEPTH, greet } = await import('../src/consumer.js');
  expect([DEPTH, greet()]).toEqual(['deep', 'hello']);
});
`,
};

interface Report {
  files: Record<
    string,
    {
      mutants: {
        status: string;
        mutatorName: string;
        location: { start: { line: number } };
      }[];
    }
  >;
}

let project = '';
let report: Report;

function statusAt(file: string, line: number): string[] {
  return (report.files[file]?.mutants ?? [])
    .filter((mutant) => mutant.mutatorName === 'StringLiteral')
    .filter((mutant) => mutant.location.start.line === line)
    .map((mutant) => mutant.status);
}

beforeAll(() => {
  project = mkdtempSync(join(realpathSync(tmpdir()), 'load-time-project-'));
  for (const [file, content] of Object.entries(PROJECT)) {
    mkdirSync(dirname(join(project, file)), { recursive: true });
    writeFileSync(join(project, file), content);
  }
  execFileSync(process.execPath, [STRYKER, 'run', 'stryker.config.mjs'], {
    cwd: project,
    stdio: 'pipe',
  });
  report = JSON.parse(readFileSync(join(project, 'report.json'), 'utf8')) as Report;
}, SUBPROCESS_TEST_TIMEOUT_MS);

afterAll(() => {
  if (project) rmSync(project, { recursive: true, force: true });
});

describe('a mutant of a module constant under the repository Stryker settings', {
  timeout: SUBPROCESS_TEST_TIMEOUT_MS,
}, () => {
  it('is judged by the test that imports the module, not by one that loads it indirectly', () => {
    expect(statusAt('src/label.js', 1)).toEqual(['Killed']);
  });

  it('is judged by the importing test when no test loads the module in its body', () => {
    expect(statusAt('src/unloaded.js', 1)).toEqual(['Killed']);
  });

  it('stays with the tests that reach it when no test imports the module', () => {
    expect(statusAt('src/deep.js', 1)).toEqual(['Killed']);
  });

  it('stays without coverage when no run evaluates it', () => {
    expect(statusAt('src/label.js', 5)).toContain('NoCoverage');
  });

  it('leaves a mutant inside a function to the tests that cover it', () => {
    expect(statusAt('src/label.js', 3)).toEqual(['Killed']);
  });
});
