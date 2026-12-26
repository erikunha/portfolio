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
import { inheritedEnvWithIsolatedGit } from '@/__tests__/helpers/hermetic-git';
import { plan, report, scratchCopy, sweep } from '../gates/blind-fixtures';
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

  it('counts a fixture that fails under the blinding and reports one that stays green', () => {
    const passes = (fixture: string) =>
      // behavioral-test-allow: reads the manifest of the seeded temporary tree
      fixture === 'pair.test.ts' ? intact() : read('scripts/gates/manifest.ts') !== '';

    const results = sweep(root, planned([PAIR, DIRECT]).blindings, passes);

    expect(results.map((result) => [result.gate, result.verdict])).toEqual([
      ['check:pair', 'caught'],
      ['check:pair', 'caught'],
      ['direct', 'stayed green'],
    ]);
  });

  it('restores every file, even when a run throws', () => {
    let runs = 0;
    const passes = () => {
      runs += 1;
      if (runs > 1) throw new Error('the runner died');
      return true;
    };

    expect(() => sweep(root, planned([PAIR]).blindings, passes)).toThrow('the runner died');
    expect(read('package.json')).toBe(PACKAGE);
  });

  it('counts nothing for a fixture that fails before any blinding', () => {
    const results = sweep(root, planned([DIRECT]).blindings, () => false);

    expect(results.map((result) => result.verdict)).toEqual(['failed unblinded']);
  });

  it('exits 0 only when every blinding was caught', () => {
    const caught = { gate: 'a', label: 'x', fixture: 'f', verdict: 'caught' } as const;
    const green = { ...caught, gate: 'b', verdict: 'stayed green' } as const;

    expect(report([caught], []).code).toBe(0);
    expect(report([caught, green], [{ gate: 'c', reason: 'why' }])).toEqual({
      code: 1,
      lines: [
        'stayed green: b, x (f)',
        'left: c, why',
        '2 rows blinded in 2 blindings, 1 caught, 1 rows left',
      ],
    });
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
