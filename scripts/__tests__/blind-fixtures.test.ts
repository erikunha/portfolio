import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runLine, scriptLine } from '@/__tests__/helpers/gate-command';
import { inheritedEnvWithIsolatedGit } from '@/__tests__/helpers/hermetic-git';
import { plan, type Run, report, scratchCopy, sweep, vitestRun } from '../gates/blind-fixtures';
import type { Gate } from '../gates/manifest';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;
const PACKAGE = JSON.stringify({
  scripts: { 'check:pair': 'tsx one.ts && tsx two.ts', 'test:redis': 'vitest run' },
});
const MANIFEST = "[{ command: 'pnpm exec tsx scripts/gates/direct.ts --max=1' }]";

const row = (id: string, command: string, proof: { fixture: string } | { fixtureGap: string }) =>
  ({
    id,
    command,
    runner: 'verify',
    tier: 'fast',
    blocking: true,
    adr: 'docs/adr/none.md',
    remediation: 'none',
    ...proof,
  }) as Gate;

const PAIR = row('check:pair', 'pnpm check:pair', { fixture: 'pair.test.ts' });
const DIRECT = row('direct', 'pnpm exec tsx scripts/gates/direct.ts --max=1', {
  fixture: 'direct.test.ts',
});
const GATES = [
  PAIR,
  DIRECT,
  row('journeys', 'pnpm playwright test tests/e2e/', { fixture: 'tests/e2e/a.spec.ts' }),
  row('build', 'pnpm build', { fixtureGap: 'no seeded build' }),
  row('queue', 'pnpm test:redis', { fixture: 'queue.redis.test.ts' }),
];

let root = '';

function write(file: string, body: string): void {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), body);
}

const read = (file: string): string => readFileSync(join(root, file), 'utf8');

const planned = (gates = GATES, redis = false) =>
  plan(gates, { packageText: PACKAGE, manifestText: MANIFEST, redis });

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'blind-fixtures-test-'));
  write('package.json', PACKAGE);
  write('scripts/gates/manifest.ts', MANIFEST);
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('the plan of a blinding sweep', () => {
  it('blinds each segment of a package script in package.json', () => {
    const scripts = planned([PAIR]).blindings.map(
      (blinding) => [blinding.file, JSON.parse(blinding.content).scripts['check:pair']] as const,
    );

    expect(scripts).toEqual([
      ['package.json', 'true && tsx two.ts'],
      ['package.json', 'tsx one.ts && true'],
    ]);
  });

  it('blinds a command that only the manifest holds in the manifest', () => {
    expect(planned([DIRECT]).blindings).toEqual([
      expect.objectContaining({
        file: 'scripts/gates/manifest.ts',
        content: "[{ command: 'true' }]",
        fixture: 'direct.test.ts',
      }),
    ]);
  });

  it('leaves each row it cannot prove and says why', () => {
    expect(planned().left).toEqual([
      { gate: 'journeys', reason: 'its fixture is a browser spec that the command itself runs' },
      { gate: 'build', reason: 'no seeded build' },
      { gate: 'queue', reason: 'its fixture needs REDIS_TEST_URL' },
    ]);
    expect(planned(GATES, true).left.map((entry) => entry.gate)).toEqual(['journeys', 'build']);
  });

  it('refuses a manifest command it cannot find exactly once', () => {
    const elsewhere = row('gone', 'node gone.ts', { fixture: 'gone.test.ts' });

    expect(() => planned([elsewhere])).toThrow('gone');
  });
});

describe('a blinding sweep', () => {
  const intact = (): boolean => read('package.json') === PACKAGE;
  const PASSED: Run = { outcome: 'passed' };
  const FAILED: Run = { outcome: 'assertion failed' };
  const UNKNOWN: Run = { outcome: 'unknown', tail: 'listen EINVAL' };

  it('counts a fixture whose assertion fails and reports one that stays green', () => {
    const run = (fixture: string) => (fixture === 'pair.test.ts' && !intact() ? FAILED : PASSED);

    const results = sweep(root, planned([PAIR, DIRECT]).blindings, run);

    expect(results.map((result) => [result.gate, result.verdict])).toEqual([
      ['check:pair', 'caught'],
      ['check:pair', 'caught'],
      ['direct', 'stayed green'],
    ]);
  });

  it('does not measure a blinded run that ends without a failed assertion', () => {
    // behavioral-test-allow: reads the manifest of the seeded temporary tree
    const run = () => (read('scripts/gates/manifest.ts') === MANIFEST ? PASSED : UNKNOWN);

    const [result] = sweep(root, planned([DIRECT]).blindings, run);

    expect(result).toMatchObject({ verdict: 'not measured', tail: 'listen EINVAL' });
  });

  it.each([FAILED, UNKNOWN])('does not measure a fixture that is %o before any blinding', (run) => {
    const results = sweep(root, planned([DIRECT]).blindings, () => run);

    expect(results.map((result) => result.verdict)).toEqual(['not measured']);
  });

  it('restores every file, even when a run throws', () => {
    let runs = 0;
    const run = () => {
      runs += 1;
      if (runs > 1) throw new Error('the runner died');
      return PASSED;
    };

    expect(() => sweep(root, planned([PAIR]).blindings, run)).toThrow('the runner died');
    expect(read('package.json')).toBe(PACKAGE);
  });

  it('exits 0 when all is caught, 1 on a green fixture and 2 on an unmeasured one', () => {
    const caught = { gate: 'a', label: 'x', fixture: 'f', verdict: 'caught' } as const;
    const green = { ...caught, gate: 'b', verdict: 'stayed green' } as const;
    const blind = { ...caught, gate: 'd', verdict: 'not measured', tail: 'one\ntwo' } as const;

    expect(report([caught], []).code).toBe(0);
    expect(report([caught, blind], []).code).toBe(2);
    expect(report([caught, green, blind], [{ gate: 'c', reason: 'why' }])).toEqual({
      code: 1,
      lines: [
        'stayed green: b, x (f)',
        'not measured: d, x (f)',
        '  one',
        '  two',
        'left: c, why',
        '3 rows blinded in 3 blindings, 1 caught, 1 stayed green, 1 not measured, 1 rows left',
      ],
    });
  });
});

describe('the run of one fixture', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  const TEST = "import { expect, it } from 'vitest';\n";

  it.each([
    ['passed', `${TEST}it('a', () => expect(1).toBe(1));\n`],
    ['assertion failed', `${TEST}it('a', () => expect(1).toBe(2));\n`],
    ['unknown', `${TEST}it('a', () => new Promise(() => {}), 50);\n`],
    ['unknown', `${TEST}it('a', () => { throw new TypeError('broken environment'); });\n`],
    ['unknown', "import './absent';\n"],
    ['unknown', `${TEST}it('a', () => { process.kill(process.pid); });\n`],
  ])('reads as %s', (outcome, body) => {
    symlinkSync(join(process.cwd(), 'node_modules'), join(root, 'node_modules'));
    write('seed.test.ts', body);

    expect(vitestRun(root, 'seed.test.ts').outcome).toBe(outcome);
  });

  it('keeps the end of what the run said when it cannot measure', () => {
    symlinkSync(join(process.cwd(), 'node_modules'), join(root, 'node_modules'));
    write('seed.test.ts', "import './absent';\n");

    expect(vitestRun(root, 'seed.test.ts')).toMatchObject({
      tail: expect.stringContaining('absent'),
    });
  });
});

describe('the tail of an unmeasured run', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it('keeps the reason the report gives when stderr holds only a warning', () => {
    symlinkSync(join(process.cwd(), 'node_modules'), join(root, 'node_modules'));
    write(
      'seed.test.ts',
      "import { it } from 'vitest';\nprocess.stderr.write('a warning\\n');\nit('a', () => { throw new TypeError('broken environment'); });\n",
    );

    expect(vitestRun(root, 'seed.test.ts')).toMatchObject({
      tail: expect.stringMatching(/a warning[\s\S]*broken environment/),
    });
  });
});

describe('the gates:blind command', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it('starts under a long temporary folder and exits 2 when it cannot sweep', () => {
    const long = join(root, 'a-temporary-folder-with-a-long-name'.repeat(3));
    mkdirSync(long);

    const { status, output } = runLine(scriptLine('gates:blind'), {
      cwd: root,
      env: { TMPDIR: long },
    });

    expect(output).toContain('not a git repository');
    expect(status).toBe(2);
  });
});

describe('the scratch copy of a sweep', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it('holds the working tree and its own node_modules, and never writes back', () => {
    const git = (...args: string[]) =>
      execFileSync('git', args, { cwd: root, env: inheritedEnvWithIsolatedGit() });
    git('init', '-q');
    write('.gitignore', 'node_modules\nsecret.txt\n');
    write('tracked.txt', 'committed');
    git('add', '.gitignore', 'tracked.txt');
    write('untracked.txt', 'new');
    write('secret.txt', 'ignored');
    write('node_modules/.pnpm/dep/index.js', 'module.exports = 1;');
    symlinkSync('.pnpm/dep', join(root, 'node_modules/dep'));
    const copy = mkdtempSync(join(tmpdir(), 'blind-fixtures-copy-'));

    scratchCopy(root, copy);
    writeFileSync(join(copy, 'node_modules/dep/index.js'), 'changed');
    const link = readlinkSync(join(copy, 'node_modules/dep'));
    const copied = ['tracked.txt', 'untracked.txt', 'secret.txt'].map((file) =>
      existsSync(join(copy, file)),
    );
    rmSync(copy, { recursive: true, force: true });

    expect(link).toBe('.pnpm/dep');
    expect(copied).toEqual([true, true, false]);
    expect(read('node_modules/dep/index.js')).toBe('module.exports = 1;');
  });
});
