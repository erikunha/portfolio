import { execFileSync } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, it } from 'vitest';
import { hermeticEnv } from '@/__tests__/helpers/hermetic-git';
import { main, strykerRun } from '@/scripts/gates/compare-mutants';

const SUBPROCESS_TEST_TIMEOUT_MS = 180_000;
const HEAD_OF_TEST = [
  "import { beforeAll, describe, expect, it } from 'vitest';",
  "import { price } from './price.js';",
];
const STRICT = "it('charges ten per unit', () => expect(price(3)).toBe(30));";
const testFile = (...lines: string[]): string => [...HEAD_OF_TEST, ...lines, ''].join('\n');
const FILES = {
  '.gitignore': 'node_modules\n.stryker-tmp\n',
  'package.json': '{"name": "probe", "private": true, "type": "module"}\n',
  'vitest.config.mjs': "export default { test: { environment: 'node' } };\n",
  'price.js': 'export const price = (quantity) => quantity * 10;\n',
  'price.test.js': testFile(STRICT),
};

let sandbox = '';
let seed = '';
const inheritedConcurrency = process.env.STRYKER_COMPARE_CONCURRENCY;

const git = (...args: string[]): void => {
  execFileSync('git', args, { cwd: seed, env: hermeticEnv() });
};

beforeAll(() => {
  process.env.STRYKER_COMPARE_CONCURRENCY = '1';
  sandbox = mkdtempSync(join(tmpdir(), 'compare-mutants-stryker-'));
  seed = join(sandbox, 'seed');
  mkdirSync(seed);
  for (const [file, body] of Object.entries(FILES)) writeFileSync(join(seed, file), body);
  mkdirSync(join(seed, '.stryker-tmp'));
  symlinkSync(resolve('node_modules'), join(seed, 'node_modules'), 'junction');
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

afterAll(() => {
  if (inheritedConcurrency === undefined) delete process.env.STRYKER_COMPARE_CONCURRENCY;
  else process.env.STRYKER_COMPARE_CONCURRENCY = inheritedConcurrency;
  rmSync(sandbox, { recursive: true, force: true });
});

let committedSide: Promise<string> | undefined;
const measure: typeof strykerRun = async (request) => {
  if (!request.report.endsWith('before.json')) return strykerRun(request);
  committedSide ??= strykerRun(request).then(() => readFileSync(request.report, 'utf8'));
  writeFileSync(request.report, await committedSide);
};

async function compared(body: string) {
  const root = mkdtempSync(join(sandbox, 'probe-'));
  cpSync(seed, root, { recursive: true });
  writeFileSync(join(root, 'price.test.js'), body);
  writeFileSync(join(root, '.stryker-tmp/scope.txt'), 'price.js\n');
  const lines: string[] = [];
  const code = await main(['HEAD', '.stryker-tmp/scope.txt'], {
    cwd: root,
    run: measure,
    log: (line) => lines.push(line),
    err: (line) => lines.push(line),
  });
  return { code, lines: lines.join('\n') };
}

describe('mutants compared with Stryker itself', {
  concurrent: true,
  timeout: SUBPROCESS_TEST_TIMEOUT_MS,
}, () => {
  it('holds when a named test still fails on every mutant', async ({ expect }) => {
    expect(await compared(testFile(`describe('price', () => { ${STRICT} });`))).toEqual({
      code: 0,
      lines: 'held: 2 detected mutants still detected (2 mutants)',
    });
  });

  it.for<[string, string]>([
    [
      'a hook outside the tests failed',
      testFile(
        "describe('price', () => {",
        "  beforeAll(() => { if (price(3) !== 30) throw new Error('setup broke'); });",
        "  it('charges', () => expect(price(3)).not.toBe(0));",
        '});',
      ),
    ],
    [
      'an error was not handled',
      testFile(
        "it('charges', () => {",
        "  if (price(3) !== 30) void Promise.reject(new Error('loose'));",
        '  expect(price(3)).toBe(30);',
        '});',
      ),
    ],
  ])('does not hold when %s', async ([, body], { expect }) => {
    const { code, lines } = await compared(body);
    expect(code).toBe(2);
    expect(lines).toContain('incomparable: not-measured: ');
    expect(lines).toContain('after Killed with an error outside a test');
  });
});
