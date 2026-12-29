import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, matchesGlob } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { lockProblems } from '@/__tests__/helpers/ratchet-lock';
import playwright from '@/playwright.config';
import unit from '@/vitest.config';
import redis from '@/vitest.redis.config';
import { inManifestOrder, STAGES, type Stage } from '../ci/ci-full-stages';
import { runSteps, SUITE_STEP_ID, VERIFY_STEPS } from '../ci/verify';
import { fixtureGaps, GATES, type Gate, gateCommand, gatesFor } from '../gates/manifest';
import { countProblems, type RatchetFile, readRatchet } from '../gates/ratchet';
import { runRemembering } from '../lib/failure-record';

const ROOT = process.cwd();
const ADR_DIR = 'docs/adr/';
const CI_LOCAL = 'ci-local';
const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;
const ratchet = readRatchet(ROOT);
const ids = GATES.map((entry) => entry.id);

const PRIOR_VERIFY_ORDER = [
  'pnpm typecheck',
  'pnpm test:coverage',
  'pnpm check',
  'pnpm validate-content',
  'pnpm check:client-naming',
  'pnpm check:shell-dom-writes',
  'pnpm check:css-ownership',
  'pnpm check:dep-pinning',
  'pnpm check:dependency-vetting',
  'pnpm check:harness-size',
  'pnpm check:component-docs',
  'pnpm check:section-order',
  'pnpm check:doc-drift',
  'pnpm check:decisions-index',
  'pnpm check:baseline-docs',
  'pnpm check:discovery',
  'pnpm check:lastmod',
  'pnpm check:city-shaders',
  'pnpm check:no-dashes',
  'pnpm check:detect-changes-paths',
  'pnpm check:test-integrity',
  'pnpm lint:contrast',
  'pnpm lint:css-tokens',
  'pnpm check:ratchet',
  'pnpm check:comments',
];

const stage = (id: string): Stage => ({
  id,
  title: id,
  jobs: [],
  mirrors: [],
  steps: [],
  command: () => ({ file: 'true', args: [] }),
});

describe('the gate manifest', () => {
  it('names every gate once', () => {
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('gives every gate a decision record, a remediation line and a seeded violation or a reason', () => {
    const broken = GATES.filter(
      (entry: Gate) =>
        !entry.adr.startsWith(ADR_DIR) ||
        !existsSync(join(ROOT, entry.adr)) ||
        entry.remediation.trim() === '' ||
        ('fixture' in entry ? !existsSync(join(ROOT, entry.fixture)) : entry.fixtureGap === ''),
    );
    expect(broken.map((entry) => entry.id)).toEqual([]);
  });

  it('is the verify step list: the static gates in manifest order, then the suite that waits on them', () => {
    const suite = 'pnpm test:coverage';
    const staticGates = PRIOR_VERIFY_ORDER.filter((command) => command !== suite);
    expect(VERIFY_STEPS.map((step) => step.command)).toEqual([...staticGates, suite]);
    expect(VERIFY_STEPS.at(-1)?.needs).toEqual(VERIFY_STEPS.slice(0, -1).map((step) => step.id));
  });

  it('is the ci:full stage list after the verify chain, in manifest order', () => {
    expect(STAGES.map((entry) => entry.id)).toEqual([
      CI_LOCAL,
      ...gatesFor('ci-full').map((entry) => entry.id),
    ]);
  });

  it('gives each mirrored stage the manifest command as its mirror', () => {
    const drift = STAGES.filter(
      (entry) => entry.id !== CI_LOCAL && entry.mirrors.length > 0,
    ).filter((entry) => entry.mirrors[0] !== gateCommand(entry.id));
    expect(drift.map((entry) => entry.id)).toEqual([]);
  });

  it('refuses a stage the manifest does not list and a gate with no stage', () => {
    expect(() => inManifestOrder([stage('a'), stage('b')], [{ id: 'a' }])).toThrow(/b/);
    expect(() => inManifestOrder([stage('a')], [{ id: 'a' }, { id: 'c' }])).toThrow(/c/);
  });

  it('refuses a command lookup for an id it does not list', () => {
    expect(() => gateCommand('no-such-gate')).toThrow(/no-such-gate/);
  });
});

interface VitestSelection {
  include?: string[];
  exclude?: string[];
}

const VITEST_PROJECTS = [...(unit.test?.projects ?? []), redis].map(
  (project) => (project as { test: VitestSelection }).test,
);
const PLAYWRIGHT_COMMAND = 'pnpm playwright test ';
const PLAYWRIGHT_SPEC = '.spec.ts';
const PROJECT_FLAG = '--project=';

const browserRuns = GATES.filter((entry) => entry.command.startsWith(PLAYWRIGHT_COMMAND)).map(
  (entry) => {
    const args = entry.command.slice(PLAYWRIGHT_COMMAND.length).split(' ');
    return {
      id: entry.id,
      paths: args.filter((arg) => !arg.startsWith('-')).map((path) => path.replace(/\/$/, '')),
      project: args.find((arg) => arg.startsWith(PROJECT_FLAG))?.slice(PROJECT_FLAG.length),
    };
  },
);

const selects = (paths: readonly string[], file: string): boolean =>
  file.endsWith(PLAYWRIGHT_SPEC) &&
  paths.some((path) => file === path || file.startsWith(`${path}/`));

function isRunBySomeSuite(file: string): boolean {
  const matches = (globs: readonly string[] = []) => globs.some((glob) => matchesGlob(file, glob));
  return (
    VITEST_PROJECTS.some((project) => matches(project.include) && !matches(project.exclude)) ||
    browserRuns.some((run) => selects(run.paths, file))
  );
}

describe('a gate fixture', () => {
  const fixtures = GATES.flatMap((entry) =>
    'fixture' in entry ? [{ id: entry.id, fixture: entry.fixture }] : [],
  );

  it('is a file that a unit, Redis or browser suite runs', () => {
    expect(fixtures.filter((entry) => !isRunBySomeSuite(entry.fixture))).toEqual([]);
  });

  it.each([
    'scripts/__tests__/fixtures/lhr-over-budget.json',
    'tests/e2e/_helpers/words.ts',
    'features/home/hero/ui/Hero/Hero.spec.ts',
  ])('is not %s, which no suite runs', (file) => {
    expect(isRunBySomeSuite(file)).toBe(false);
  });

  it('carries the tag a tag-filtered browser project needs to run it', () => {
    const skipped = fixtures.filter(({ id, fixture }) => {
      const run = browserRuns.find((candidate) => candidate.id === id);
      if (run === undefined || !selects(run.paths, fixture)) return false;
      const grep = playwright.projects?.find((project) => project.name === run.project)?.grep;
      return grep instanceof RegExp && !grep.test(readFileSync(join(ROOT, fixture), 'utf8'));
    });
    expect(skipped).toEqual([]);
  });
});

describe('the removal lock', () => {
  const lock = (gates: string[], retired: RatchetFile['retired'] = []): RatchetFile => ({
    counts: {},
    gates,
    retired,
  });

  it('holds every manifest gate', () => {
    expect(lockProblems(ids, ratchet, ROOT)).toEqual([]);
  });

  it('fails when a gate leaves the manifest without a decision record', () => {
    expect(lockProblems(['a'], lock(['a', 'b']), ROOT)).toEqual([
      'b left the manifest without a retired entry and a decision record',
    ]);
  });

  it('accepts a removed gate retired by a record that exists', () => {
    const adr = 'docs/adr/0005-gate-manifest.md';
    expect(lockProblems(['a'], lock(['a'], [{ id: 'b', adr }]), ROOT)).toEqual([]);
  });

  it('fails a retirement whose record does not exist, and a gate missing from the lock', () => {
    expect(
      lockProblems(['a', 'c'], lock(['a'], [{ id: 'b', adr: 'docs/adr/none.md' }]), ROOT),
    ).toEqual([
      'c is in the manifest but not in the lock list of scripts/gates/ratchet.json',
      'b is retired by docs/adr/none.md, which does not exist',
    ]);
  });
});

describe('the ratchet', () => {
  it('holds the committed count of gates without a seeded violation', () => {
    expect(ratchet.counts['gate-fixture-gaps']).toBe(fixtureGaps());
  });

  it('fails a count that rose, asks to lower a count that fell, and passes one that held', () => {
    expect(countProblems({ a: 3, b: 3, c: 3 }, { a: 4, b: 2, c: 3 })).toEqual([
      'a: 4 is above the committed 3; a count may only fall',
      'b: 2 is below the committed 3; lower it to 2',
    ]);
  });

  it('fails a measured count with no committed start and a committed count with no measurement', () => {
    expect(countProblems({ gone: 1 }, { fresh: 2 })).toEqual([
      'fresh: commit its starting count 2 in scripts/gates/ratchet.json',
      'gone: the committed count has no measurement',
    ]);
  });
});

describe('the gates a later run may reuse', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it('leaves out every gate that reads refs, the environment, build output or the clock', async () => {
    vi.stubEnv('GIT_DIR', undefined);
    vi.stubEnv('GIT_WORK_TREE', undefined);
    vi.stubEnv('GIT_INDEX_FILE', undefined);
    const root = mkdtempSync(join(tmpdir(), 'reuse-'));
    const git = (...args: string[]) =>
      execFileSync(
        'git',
        ['-c', 'user.name=t', '-c', 'user.email=t@e.invalid', '-c', 'core.hooksPath=', ...args],
        { cwd: root },
      );
    git('init', '-q');
    git('commit', '-q', '--allow-empty', '-m', 'base');
    const run = async () => {
      const ran: string[] = [];
      await runRemembering(VERIFY_STEPS, {
        root,
        fresh: false,
        wholeAlways: SUITE_STEP_ID,
        concurrency: 1,
        run: runSteps,
        execute: async ({ id }) => {
          ran.push(id);
          return { code: 0, output: '' };
        },
      });
      return ran.sort();
    };
    await run();
    expect(await run()).toEqual(
      ['check:client-naming', 'check:decisions-index', SUITE_STEP_ID, 'typecheck'].sort(),
    );
  });
});
