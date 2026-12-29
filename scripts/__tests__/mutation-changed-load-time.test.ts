import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadTimeTests, withReadableErrors } from '@/scripts/gates/mutation-changed-load-time.ts';
import {
  instrumentedMutants,
  type PlannedPart,
  splitSource,
} from '@/scripts/gates/mutation-changed-split.ts';

const TIMEOUT_MS = 60_000;
const FILE = 'lib/log/redact.ts';
const OWN_TEST = 'lib/log/redact.test.ts';
const content = readFileSync(FILE, 'utf8');
const configUrl = new URL('../gates/stryker-changed.config.mjs', import.meta.url).href;
const PRINT_CONFIG = `const { default: config } = await import(${JSON.stringify(configUrl)});
process.stdout.write(JSON.stringify([config.ignoreStatic, config.ignorePatterns]));`;

function changedConfig(tests: string): [boolean, string[]] {
  const printed = execFileSync(process.execPath, ['--input-type=module', '-e', PRINT_CONFIG], {
    encoding: 'utf8',
    stdio: 'pipe',
    env: {
      ...process.env,
      STRYKER_CHANGED_RUN_DIR: '/reports',
      STRYKER_CHANGED_FILES: JSON.stringify([FILE]),
      STRYKER_CHANGED_SANDBOX: '/sandbox',
      STRYKER_CHANGED_LINES: '',
      STRYKER_CHANGED_TESTS: tests,
    },
  });
  return JSON.parse(printed) as [boolean, string[]];
}

async function loadTimeLines(): Promise<number[]> {
  const mutants = await instrumentedMutants(FILE, content, true);
  const firstFunction = content.split('\n').findIndex((line) => line.startsWith('function '));
  return mutants.map((m) => m.location.start.line + 1).filter((line) => line <= firstFunction);
}

describe('the parts of a file built of constants that load with it', {
  timeout: TIMEOUT_MS,
}, () => {
  it('keeps the constants apart and measures them against the tests that import the file', async () => {
    const { parts } = await splitSource(FILE, content);
    const atLoad = await loadTimeLines();
    const holds = ({ start, end }: PlannedPart) =>
      atLoad.filter((line) => line >= start && line <= end).length;

    const loading = parts.filter((part) => holds(part) > 0);

    expect(loading.length).toBeGreaterThan(0);
    for (const part of loading) {
      expect(holds(part)).toBe(part.mutants);
      expect(await loadTimeTests(FILE, content, part)).toContain(OWN_TEST);
    }
  });

  it('leaves a part of functions to the tests that cover each mutant', async () => {
    const { parts } = await splitSource(FILE, content);

    const last = parts.at(-1) as PlannedPart;

    expect(await loadTimeTests(FILE, content, last)).toEqual([]);
  });

  it('runs the constants under the named tests alone', () => {
    const [ignoreStatic, ignored] = changedConfig(JSON.stringify([OWN_TEST]));

    expect(ignoreStatic).toBe(false);
    expect(ignored.slice(-2)).toEqual(['**/*.test.*', `!${OWN_TEST}`]);
  });

  it('keeps the repository settings when no tests are named', () => {
    const [ignoreStatic, ignored] = changedConfig('');

    expect(ignoreStatic).toBe(true);
    expect(ignored).not.toContain('**/*.test.*');
  });
});

describe('an unhandled error that Vitest reports as a plain record', () => {
  it('reaches Stryker with its message and the test file that left it', async () => {
    const reported = {
      name: 'AbortError',
      message: 'the request outlived its test',
      stack: 'AbortError: the request outlived its test\n    at load (lib/city.ts:4:2)',
      type: 'Unhandled Rejection',
      VITEST_TEST_PATH: 'lib/city.test.ts',
      toString: 'Function<toString>',
    };
    const errorsSet = new Set<unknown>();
    const runner = {
      ctx: { state: { errorsSet }, start: () => Promise.resolve() },
      init: async () => {
        runner.ctx.start = async () => void errorsSet.add(reported);
      },
    };

    withReadableErrors(runner);
    await runner.init();
    await runner.ctx.start();

    const text = [...errorsSet].map(String).join('\n');
    expect(text).toContain('AbortError: the request outlived its test');
    expect(text).toContain('Unhandled Rejection in lib/city.test.ts');
  });
});
