import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { hermeticEnv } from '@/__tests__/helpers/hermetic-git';
import { main } from '@/scripts/gates/seeded-faults';

const SUBPROCESS_TEST_TIMEOUT_MS = 120_000;
const LOOP_DEADLINES = { cleanRunMs: 60_000, faultedFloorMs: 5_000 };
const VITEST = resolve('node_modules/vitest/vitest.mjs');
const FILES = {
  '.gitignore': 'node_modules\n',
  'package.json': '{"name": "probe", "private": true, "type": "module"}\n',
  'vitest.config.mjs': [
    'class Budget { onTestRunEnd() { process.exitCode = 1; } }',
    'export default {',
    '  test: {',
    "    pool: 'forks',",
    '    reporters: [new Budget()],',
    '    execArgv: [],',
    '  },',
    '};',
    '',
  ].join('\n'),
  'a.js': [
    "export const word = 'kept';",
    "export const spare = 'spare';",
    'export const wait = 0;',
    'export const stride = 1;',
    'export function count() { let total = 0; while (total < 3) total += stride; return total; }',
    '',
  ].join('\n'),
  'a.test.js': [
    "import { expect, test } from 'vitest';",
    "import { count, wait, word } from './a.js';",
    "test('counts to three', () => { expect(count()).toBe(3); });",
    "test('says the word', () => { expect(word).toBe('kept'); });",
    "test('answers in time', () => new Promise((done) => { if (!wait) done(); }), 200);",
    '',
  ].join('\n'),
};

let root = '';
let repo = '';
const path = process.env.PATH;

const stubCalls = (): string => join(root, 'stub-calls');

const git = (...args: string[]): void => {
  execFileSync('git', args, { cwd: repo, env: hermeticEnv() });
};

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'seeded-faults-vitest-'));
  repo = join(root, 'repo');
  mkdirSync(repo);
  mkdirSync(join(root, 'bin'));
  for (const [file, body] of Object.entries(FILES)) writeFileSync(join(repo, file), body);
  symlinkSync(resolve('node_modules'), join(repo, 'node_modules'), 'junction');
  writeFileSync(
    join(root, 'bin/pnpm'),
    `#!/bin/sh\nprintf x >> '${stubCalls()}'\nshift 2\nexec '${process.execPath}' '${VITEST}' "$@"\n`,
  );
  chmodSync(join(root, 'bin/pnpm'), 0o755);
  git('init', '-q');
  git('add', '-A');
  git(
    '-c',
    'user.name=test',
    '-c',
    'user.email=test@example.com',
    '-c',
    'commit.gpgsign=false',
    '-c',
    'core.hooksPath=/dev/null',
    'commit',
    '-qm',
    'seed',
  );
});

beforeEach(() => {
  vi.stubEnv('PATH', `${join(root, 'bin')}${delimiter}${path}`);
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

async function seeded(file: string, old: string, next: string, deadlines?: typeof LOOP_DEADLINES) {
  const list = join(root, 'list.json');
  const scope = join(root, 'scope.txt');
  const result = join(root, 'result.json');
  writeFileSync(
    list,
    JSON.stringify({
      module: 'probe',
      faults: [{ id: 'F1', kind: 'text', file, old, new: next, occurrence: null }],
    }),
  );
  writeFileSync(scope, 'a.js\n');
  rmSync(result, { force: true });
  rmSync(stubCalls(), { force: true });
  const lines: string[] = [];
  const code = await main([list, scope, result], {
    cwd: repo,
    ...(deadlines && { deadlines }),
    log: (line) => lines.push(line),
    err: (line) => lines.push(line),
  });
  expect(existsSync(stubCalls()), 'the run left the stub and reached the installed pnpm').toBe(
    true,
  );
  const verdict = existsSync(result)
    ? (JSON.parse(readFileSync(result, 'utf8')).faults.F1.verdict as string)
    : null;
  return { code, verdict, lines };
}

describe('seeded faults with Vitest itself', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it('counts a failed assertion as caught', async () => {
    expect(await seeded('a.js', "'kept'", "'lost'")).toMatchObject({ code: 0, verdict: 'caught' });
  });

  it('drops the configured reporters, so their exit code decides nothing', async () => {
    expect(await seeded('a.js', "'spare'", "'other'")).toMatchObject({
      code: 0,
      verdict: 'missed',
    });
  });

  it('stops a fault that never leaves a synchronous loop, names it and restores the file', async () => {
    const { code, verdict, lines } = await seeded(
      'a.js',
      'stride = 1',
      'stride = 0',
      LOOP_DEADLINES,
    );
    expect({ code, verdict }).toEqual({ code: 2, verdict: null });
    expect(lines).toEqual([
      expect.stringContaining('seeded-faults: F1: not measured, still running at the'),
    ]);
    expect(readFileSync(join(repo, 'a.js'), 'utf8')).toBe(FILES['a.js']);
  });

  it.each([
    ['a test that timed out', 'a.js', 'wait = 0', 'wait = 1', 'timeout in answers in time'],
    [
      'a worker that did not start',
      'vitest.config.mjs',
      'execArgv: []',
      "execArgv: ['--no-such-flag']",
      'unhandled error: ',
    ],
    [
      'a test file that did not load',
      'a.js',
      "export const spare = 'spare';",
      "export const spare = 'spare';\nthrow new Error('broken');",
      'error outside a test in a.test.js: broken',
    ],
  ])('measures nothing from %s', async (_case, file, old, next, why) => {
    const { code, verdict, lines } = await seeded(file, old, next);
    expect({ code, verdict }).toEqual({ code: 2, verdict: null });
    expect(lines).toEqual([expect.stringContaining(`seeded-faults: F1: not measured, ${why}`)]);
  });
});
