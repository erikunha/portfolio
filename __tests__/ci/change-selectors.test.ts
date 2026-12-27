import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { main } from '@/scripts/ci/detect-changes.ts';
import { unclassifiedFiles } from '@/scripts/gates/check-detect-changes-paths.ts';
import { CANARY_FILE } from '@/scripts/gates/stryker-canary.config.mjs';
import vitestConfig from '@/vitest.config.ts';
import { inheritedEnvWithIsolatedGit } from '../helpers/hermetic-git';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;
const ROOT = process.cwd();
const DETECT_CHANGES = resolve(ROOT, 'scripts/ci/detect-changes.ts');
const SETUP_ACTION = '.github/actions/setup/action.yml';
const REDIS_PROJECT_CONFIG = 'vitest.redis.config.ts';
const CONTACT_SURFACE = [
  'features/contact/server/outbox.ts',
  'features/contact/server/outbox.redis.test.ts',
  'lib/redis/redis.ts',
  'tests/redis/redis-bridge.ts',
  REDIS_PROJECT_CONFIG,
  'vitest.config.ts',
  'package.json',
  'pnpm-lock.yaml',
  '.github/workflows/ci.yml',
  SETUP_ACTION,
];
const CANARY_STEP_ID = 'mutation-surface-diff';
const UNREADABLE_SHA = '0123456789abcdef0123456789abcdef01234567';
const expression = (inner: string): string => `\${{ ${inner} }}`;

interface Step {
  id?: string;
  run?: string;
  env?: Record<string, string>;
}

const workflow = parse(readFileSync(`${ROOT}/.github/workflows/ci.yml`, 'utf8')) as {
  jobs: Record<string, { steps?: Step[] }>;
};
const canaryStep = (workflow.jobs.unit?.steps ?? []).find(
  (step) => step.id === CANARY_STEP_ID,
) as Step;

const canaryFile = CANARY_FILE as string;
const canaryTest = canaryFile.replace(/\.ts$/, '.test.ts');
const globalSetup = [vitestConfig.test?.globalSetup ?? []]
  .flat()
  .map((file) => file.replace(/^\.\//, ''));

let repo: string;
let seeded: { fork: string; main: string };

const git = (...args: string[]) =>
  execFileSync('git', args, { cwd: repo, encoding: 'utf8', env: inheritedEnvWithIsolatedGit() });

const write = (file: string, body: string) => {
  mkdirSync(dirname(join(repo, file)), { recursive: true });
  writeFileSync(join(repo, file), body);
};

function seedForkPoint(): { fork: string; main: string } {
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 't@t');
  git('config', 'user.name', 't');
  for (const seed of [
    'package.json',
    'README.md',
    'app/page.tsx',
    'components/Hero/Hero.tsx',
    ...CONTACT_SURFACE,
    canaryFile,
    canaryTest,
    ...globalSetup,
  ]) {
    write(seed, `${seed} at the fork point\n`);
  }
  git('add', '-A');
  git('commit', '-q', '-m', 'fork point');
  const fork = git('rev-parse', 'HEAD').trim();
  write('app/page.tsx', 'main moved on after the fork point\n');
  git('commit', '-q', '-am', 'main moved on');
  return { fork, main: git('rev-parse', 'HEAD').trim() };
}

function pullRequestTouching(file: string): { base: string; head: string } {
  git('checkout', '-q', '-B', 'pr', seeded.fork);
  write(file, `${file} changed by the pull request\n`);
  git('commit', '-q', '-am', 'pull request change');
  const head = git('rev-parse', 'HEAD').trim();
  git('checkout', '-q', 'main');
  return { base: seeded.main, head };
}

function outputs(file: string): Record<string, string> {
  return Object.fromEntries(
    readFileSync(file, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => line.split('=') as [string, string]),
  );
}

function detectInputs(base: string, head: string) {
  const out = join(repo, '.git', 'detect-changes-output');
  writeFileSync(out, '');
  const env = inheritedEnvWithIsolatedGit({
    EVENT_NAME: 'pull_request',
    BASE_SHA: base,
    HEAD_SHA: head,
    GITHUB_OUTPUT: out,
  });
  return { out, env };
}

function detectChanges(base: string, head: string) {
  const { out, env } = detectInputs(base, head);
  let stderr = '';
  const status = main({ env, cwd: repo, err: (text) => (stderr += text) });
  return { status, stderr, outputs: outputs(out) };
}

function runDetectChangesStep(base: string, head: string) {
  const { out, env } = detectInputs(base, head);
  const run = spawnSync(process.execPath, [DETECT_CHANGES], {
    cwd: repo,
    encoding: 'utf8',
    env,
  });
  return { status: run.status, stderr: run.stderr, outputs: outputs(out) };
}

function canaryStepEnv(base: string, head: string): Record<string, string> {
  const values: Record<string, string> = {
    [expression('github.event.pull_request.base.sha')]: base,
    [expression('github.event.pull_request.head.sha')]: head,
  };
  return Object.fromEntries(
    Object.entries(canaryStep.env ?? {}).map(([name, template]) => {
      const value = values[template];
      if (value === undefined)
        throw new Error(`the canary step reads ${template}, unmodelled here`);
      return [name, value];
    }),
  );
}

function canarySelected(base: string, head: string): string | undefined {
  const out = join(repo, 'canary-output');
  writeFileSync(out, '');
  execFileSync('bash', ['-e', '-c', canaryStep.run ?? ''], {
    cwd: repo,
    env: inheritedEnvWithIsolatedGit({ ...canaryStepEnv(base, head), GITHUB_OUTPUT: out }),
  });
  return outputs(out).changed;
}

describe('pull request selectors over a synthetic merge base', {
  timeout: SUBPROCESS_TEST_TIMEOUT_MS,
}, () => {
  beforeAll(() => {
    repo = mkdtempSync(join(tmpdir(), 'change-selectors-'));
    seeded = seedForkPoint();
  });
  afterAll(() => rmSync(repo, { recursive: true, force: true }));

  it('reads the canary target, its test and the vitest global setup from the repository', () => {
    expect(globalSetup.length).toBeGreaterThan(0);
    for (const file of [canaryFile, canaryTest, ...globalSetup]) {
      expect(existsSync(join(ROOT, file)), `${file} must exist in the repository`).toBe(true);
    }
  });

  it('arms app and ui for a diff that touches only the setup action every expensive job uses', () => {
    const { base, head } = pullRequestTouching(SETUP_ACTION);
    const run = detectChanges(base, head);
    expect(run.status).toBe(0);
    expect(run.outputs).toMatchObject({ app: 'true', ui: 'true' });
  });

  it.each(CONTACT_SURFACE)('arms the contact Redis job for a diff that touches only %s', (file) => {
    const { base, head } = pullRequestTouching(file);
    const run = detectChanges(base, head);
    expect(run.status).toBe(0);
    expect(run.outputs.contact).toBe('true');
  });

  it('keeps the contact Redis job off for an app change outside the contact surface', () => {
    const { base, head } = pullRequestTouching('components/Hero/Hero.tsx');
    const run = detectChanges(base, head);
    expect(run.status).toBe(0);
    expect(run.outputs).toMatchObject({ app: 'true', contact: 'false' });
  });

  it.each<[string, string]>([
    ['the canary target', canaryFile],
    ['the canary target test', canaryTest],
    ...globalSetup.map((file): [string, string] => ['the vitest global setup', file]),
  ])('arms the mutation canary for a diff that touches only %s (%s)', (_role, file) => {
    const { base, head } = pullRequestTouching(file);
    expect(canarySelected(base, head)).toBe('true');
  });

  it('keeps literal false flags and the canary off for a README-only diff while main moved on', () => {
    const { base, head } = pullRequestTouching('README.md');
    const run = runDetectChangesStep(base, head);
    expect(run.status).toBe(0);
    expect(run.outputs).toEqual({ ai: 'false', app: 'false', ui: 'false', contact: 'false' });
    expect(canarySelected(base, head)).toBe('false');
  });

  it('runs the canary when the diff cannot be read', () => {
    const { head } = pullRequestTouching('README.md');
    expect(canarySelected(UNREADABLE_SHA, head)).toBe('true');
  });

  it('fails detect-changes, and so ci-gate, when the diff cannot be read', () => {
    const { head } = pullRequestTouching('README.md');
    const run = runDetectChangesStep(UNREADABLE_SHA, head);
    expect(run.status).toBe(1);
    expect(run.stderr).toContain('[detect-changes] git diff');
  });
});

describe('change-filter gate scope', () => {
  it('classifies the setup action the expensive jobs use', () => {
    expect(unclassifiedFiles([SETUP_ACTION])).toEqual([]);
  });

  it('classifies the Redis project config through the contact filter', () => {
    expect(unclassifiedFiles([REDIS_PROJECT_CONFIG])).toEqual([]);
  });

  it('fails closed on a new composite action no filter or ignore entry covers', () => {
    const newAction = '.github/actions/new-action/action.yml';
    expect(unclassifiedFiles([newAction])).toEqual([newAction]);
  });
});
