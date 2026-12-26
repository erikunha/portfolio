import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  cpSync,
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
import { afterAll, beforeAll, type ExpectStatic } from 'vitest';
import { hermeticEnv } from '@/__tests__/helpers/hermetic-git';
import { main } from '@/scripts/gates/seeded-faults';

export const SUBPROCESS_TEST_TIMEOUT_MS = 120_000;
const VITEST = resolve('node_modules/vitest/vitest.mjs');
const STUB_CALLS = 'stub-calls';
export const FILES = {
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

let sandbox = '';
let seed = '';
const inheritedPath = process.env.PATH;

const git = (...args: string[]): void => {
  execFileSync('git', args, { cwd: seed, env: hermeticEnv() });
};

export function registerSeededVitestRepo(): void {
  beforeAll(() => {
    sandbox = mkdtempSync(join(tmpdir(), 'seeded-faults-vitest-'));
    seed = join(sandbox, 'seed');
    const bin = join(sandbox, 'bin');
    mkdirSync(seed);
    mkdirSync(bin);
    for (const [file, body] of Object.entries(FILES)) writeFileSync(join(seed, file), body);
    symlinkSync(resolve('node_modules'), join(seed, 'node_modules'), 'junction');
    writeFileSync(
      join(bin, 'pnpm'),
      `#!/bin/sh\nprintf x >> ../${STUB_CALLS}\nshift 2\nexec '${process.execPath}' '${VITEST}' "$@"\n`,
    );
    chmodSync(join(bin, 'pnpm'), 0o755);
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
    process.env.PATH = `${bin}${delimiter}${inheritedPath}`;
  });

  afterAll(() => {
    if (inheritedPath === undefined) delete process.env.PATH;
    else process.env.PATH = inheritedPath;
    rmSync(sandbox, { recursive: true, force: true });
  });
}

export async function seeded(
  expect: ExpectStatic,
  [file, old, next]: [string, string, string],
  deadlines?: NonNullable<Parameters<typeof main>[1]>['deadlines'],
) {
  const probe = mkdtempSync(join(sandbox, 'probe-'));
  const repo = join(probe, 'repo');
  cpSync(seed, repo, { recursive: true });
  const list = join(probe, 'list.json');
  const scope = join(probe, 'scope.txt');
  const result = join(probe, 'result.json');
  writeFileSync(
    list,
    JSON.stringify({
      module: 'probe',
      faults: [{ id: 'F1', kind: 'text', file, old, new: next, occurrence: null }],
    }),
  );
  writeFileSync(scope, 'a.js\n');
  const lines: string[] = [];
  const code = await main([list, scope, result], {
    cwd: repo,
    ...(deadlines && { deadlines }),
    log: (line) => lines.push(line),
    err: (line) => lines.push(line),
  });
  expect(
    existsSync(join(probe, STUB_CALLS)),
    'the run left the stub and reached the installed pnpm',
  ).toBe(true);
  const verdict = existsSync(result)
    ? (JSON.parse(readFileSync(result, 'utf8')).faults.F1.verdict as string)
    : null;
  return { repo, code, verdict, lines };
}
