import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { text } from 'node:stream/consumers';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  exitCodeFor,
  renderReport,
  runSteps,
  SUITE_STEP_ID,
  VERIFY_STEPS,
  type VerifyStep,
} from '../ci/verify';
import { failedTestFiles, recordPath, runRemembering } from '../lib/failure-record';

const REPO = join(import.meta.dirname, '../..');
const CONCURRENCY = 4;
const HOUR_MS = 3_600_000;
const OLD_HOURS = 73;
const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;
const STATIC_IDS = ['lint', 'types'];
const STEPS: readonly VerifyStep[] = [
  { id: 'lint', command: 'pnpm lint', needs: [], contentOnly: true },
  { id: 'types', command: 'pnpm types', needs: [], contentOnly: true },
  { id: SUITE_STEP_ID, command: 'pnpm test:coverage', needs: STATIC_IDS },
];
const RED_SUITE = ' FAIL  |unit-node| a.test.ts > adds\n FAIL  |unit-node| b.test.ts > reads\n';
const RERUN = 'rerun a.test.ts b.test.ts';

function write(root: string, path: string, content: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), content);
}

const git = (root: string, ...args: string[]): string =>
  execFileSync(
    'git',
    ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'core.hooksPath=', ...args],
    { cwd: root, encoding: 'utf8' },
  ).trim();

function repository(files: Record<string, string> = {}): string {
  const root = mkdtempSync(join(tmpdir(), 'failure-record-'));
  git(root, 'init', '-q');
  for (const [path, content] of Object.entries({ 'a.test.ts': '', 'b.test.ts': '', ...files })) {
    write(root, path, content);
  }
  git(root, 'add', '-A');
  git(root, 'commit', '-qm', 'base');
  return root;
}

interface Scenario {
  red?: readonly string[];
  notRun?: boolean;
  unnamed?: boolean;
  fresh?: boolean;
  steps?: readonly VerifyStep[];
  during?: () => unknown;
}

async function verify(root: string, scenario: Scenario = {}) {
  const ran: string[] = [];
  const outcomes = await runRemembering(scenario.steps ?? STEPS, {
    root,
    fresh: scenario.fresh ?? false,
    wholeAlways: SUITE_STEP_ID,
    concurrency: CONCURRENCY,
    run: runSteps,
    execute: async (step) => {
      const name = step.files ? `rerun ${step.files.join(' ')}` : step.id;
      ran.push(name);
      await scenario.during?.();
      if (scenario.notRun && step.id === SUITE_STEP_ID) {
        return { code: 1, output: 'lock', notRun: true };
      }
      const red = scenario.red?.includes(step.id) ?? false;
      return {
        code: red ? 1 : 0,
        output: red && step.id === SUITE_STEP_ID && !scenario.unnamed ? RED_SUITE : '',
      };
    },
  });
  return { ran, outcomes, report: renderReport(outcomes), code: exitCodeFor(outcomes) };
}

const EVERY_STEP = ['lint', 'types', SUITE_STEP_ID];
const sorted = (names: readonly string[]) => [...names].sort();

beforeEach(() => {
  vi.stubEnv('GIT_DIR', undefined);
  vi.stubEnv('GIT_WORK_TREE', undefined);
  vi.stubEnv('GIT_INDEX_FILE', undefined);
});

describe('the files a red unit run names', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it('are the failed, unloadable and over-budget files of a real vitest run', () => {
    const root = mkdtempSync(join(tmpdir(), 'failure-output-'));
    write(root, 'assert.test.mjs', "it('a', () => expect(1).toBe(2));\n");
    write(root, 'load.test.mjs', "import './missing.mjs';\n");
    write(root, 'green.test.mjs', "it('g', () => expect(1).toBe(1));\n");
    write(
      root,
      'lib/slow.test.mjs',
      "it('s', async () => { await new Promise((done) => setTimeout(done, 1600)); expect(1).toBe(1); });\n",
    );
    write(
      root,
      'vitest.config.mjs',
      `import { FileBudgetReporter } from ${JSON.stringify(join(REPO, 'vitest.config.ts'))};
export default { test: { globals: true, reporters: ['verbose', new FileBudgetReporter({ budgetMs: 1500, pollMs: 60000, suiteWarnMs: 60000, annotate: false })] } };
`,
    );
    const run = spawnSync(
      process.execPath,
      [join(REPO, 'node_modules/vitest/vitest.mjs'), 'run', '--root', root],
      { cwd: root, encoding: 'utf8', env: { ...process.env, FORCE_COLOR: '1' } },
    );
    expect(failedTestFiles(`${run.stdout}${run.stderr}`, root)).toEqual([
      'assert.test.mjs',
      'lib/slow.test.mjs',
      'load.test.mjs',
    ]);
  });
});

describe('the run after a red one', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it('runs what failed first and stops there while it still fails', async () => {
    const root = repository();
    await verify(root, { red: ['types'] });
    const second = await verify(root, { red: ['types'] });
    expect(second.ran).toEqual(['types']);
    expect(second.code).toBe(1);
    expect(second.outcomes.map(({ id, verdict }) => [id, verdict])).toEqual([
      ['types', 'failed'],
      ['lint', 'reused'],
      [SUITE_STEP_ID, 'skipped'],
    ]);
  });

  it('runs the failed test files alone, then stops while they fail', async () => {
    const root = repository();
    await verify(root, { red: [SUITE_STEP_ID] });
    write(root, 'fix.ts', 'one');
    const second = await verify(root, { red: [SUITE_STEP_ID] });
    expect(second.ran).toEqual([RERUN]);
    expect(second.report).toContain('pnpm exec vitest run a.test.ts b.test.ts');
    expect(second.report).toContain('0 passed, 1 failed, 3 skipped');
  });

  it('runs everything without an identical green record once the failures pass', async () => {
    const root = repository();
    await verify(root, { red: [SUITE_STEP_ID] });
    write(root, 'fix.ts', 'one');
    const second = await verify(root);
    expect(second.ran[0]).toBe(RERUN);
    expect(sorted(second.ran)).toEqual(sorted([RERUN, ...EVERY_STEP]));
    expect(second.code).toBe(0);
    expect((await verify(root)).ran).toEqual([SUITE_STEP_ID]);
  });

  it('keeps the failure of a whole suite that fails after the rerun passed', async () => {
    const root = repository();
    await verify(root, { red: [SUITE_STEP_ID] });
    await runRemembering(STEPS, {
      root,
      fresh: false,
      wholeAlways: SUITE_STEP_ID,
      concurrency: CONCURRENCY,
      run: runSteps,
      execute: async ({ id, files }) => {
        const red = id === SUITE_STEP_ID && !files;
        return { code: red ? 1 : 0, output: red ? RED_SUITE : '' };
      },
    });
    expect((await verify(root)).ran[0]).toBe(RERUN);
  });

  it('does not run again a failed step that just passed', async () => {
    const root = repository();
    await verify(root, { red: ['lint'] });
    write(root, 'fix.ts', 'one');
    const second = await verify(root);
    expect(second.ran).toEqual(['lint', 'types', SUITE_STEP_ID]);
    expect(second.outcomes.map(({ verdict }) => verdict)).toEqual(['passed', 'passed', 'passed']);
  });

  it('runs the static steps and shows the lock reason when the rerun is refused the lock', async () => {
    const root = repository();
    await verify(root, { red: [SUITE_STEP_ID] });
    write(root, 'fix.ts', 'one');
    const refused = await verify(root, { notRun: true });
    expect(refused.ran).toEqual(expect.arrayContaining(['lint', 'types']));
    expect(refused.outcomes.map(({ id, verdict, notRun }) => [id, verdict, notRun])).toEqual([
      ['lint', 'passed', undefined],
      ['types', 'passed', undefined],
      [SUITE_STEP_ID, 'skipped', true],
    ]);
    expect(refused.report).toContain('--- skipped pnpm test:coverage ---\nlock');
    expect((await verify(root)).ran[0]).toBe(RERUN);
  });

  it('keeps the failure of a step that was not run', async () => {
    const root = repository();
    await verify(root, { red: [SUITE_STEP_ID] });
    await verify(root, { notRun: true });
    expect((await verify(root)).ran[0]).toBe(RERUN);
  });

  it('keeps the files to rerun when the rerun fails without naming one', async () => {
    const root = repository();
    await verify(root, { red: [SUITE_STEP_ID] });
    await verify(root, { red: [SUITE_STEP_ID], unnamed: true });
    expect((await verify(root)).ran[0]).toBe(RERUN);
  });

  it('counts the failed files instead of listing a long set', async () => {
    const names = ['c', 'd', 'e', 'f', 'g', 'h'].map((name) => `${name}.test.ts`);
    const root = repository(Object.fromEntries(names.map((name) => [name, ''])));
    const output = names.map((name) => ` FAIL  |unit-node| ${name} > x`).join('\n');
    const run = () =>
      runRemembering([{ id: SUITE_STEP_ID, command: 'pnpm test:coverage', needs: [] }], {
        root,
        fresh: false,
        wholeAlways: SUITE_STEP_ID,
        concurrency: CONCURRENCY,
        run: runSteps,
        execute: async () => ({ code: 1, output }),
      });
    await run();
    expect(renderReport(await run())).toContain('pnpm exec vitest run 6 files (failed before)');
  });

  it('runs everything where there is no repository to keep a record in', async () => {
    const root = mkdtempSync(join(tmpdir(), 'failure-record-bare-'));
    vi.stubEnv('GIT_CEILING_DIRECTORIES', dirname(root));
    expect((await verify(root)).ran).toEqual(['lint', 'types', SUITE_STEP_ID]);
  });

  it('does not count a step that was not run as a failure', async () => {
    const root = repository();
    await verify(root, { notRun: true });
    write(root, 'fix.ts', 'one');
    expect((await verify(root)).ran).toEqual(['lint', 'types', SUITE_STEP_ID]);
  });

  it('skips a failed file that no longer exists and runs the whole step', async () => {
    const root = repository();
    await verify(root, { red: [SUITE_STEP_ID] });
    rmSync(join(root, 'a.test.ts'));
    rmSync(join(root, 'b.test.ts'));
    expect((await verify(root)).ran[0]).toBe(SUITE_STEP_ID);
  });
});

describe('a reused static pass', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it('is printed as reused with the time and commit of its run, never as passed', async () => {
    const root = repository();
    const commit = git(root, 'rev-parse', '--short', 'HEAD');
    await verify(root);
    const second = await verify(root);
    expect(second.ran).toEqual([SUITE_STEP_ID]);
    expect(second.report).toMatch(
      new RegExp(
        `reused +0\\.0s +pnpm lint \\(passed \\d{4}-\\d\\d-\\d\\dT[\\d:]+Z at ${commit}\\)`,
      ),
    );
    expect(second.report).toContain('1 passed, 0 failed, 0 skipped, 2 reused');
    expect(second.code).toBe(0);
  });

  it('says when the reused run had uncommitted changes', async () => {
    const root = repository();
    write(root, 'fix.ts', 'one');
    await verify(root);
    expect((await verify(root)).report).toContain('plus uncommitted changes)');
  });

  it.each([
    ['a changed file', (root: string) => write(root, 'a.test.ts', 'changed')],
    ['a new file', (root: string) => write(root, 'new.ts', '')],
  ])('is not taken after %s', async (_name, change) => {
    const root = repository();
    await verify(root);
    change(root);
    expect((await verify(root)).ran).toEqual(expect.arrayContaining(EVERY_STEP));
  });

  it('is not taken after a new file is added to the index, which some gates scan', async () => {
    const root = repository();
    write(root, 'new.ts', '');
    await verify(root);
    git(root, 'add', 'new.ts');
    expect((await verify(root)).ran).toHaveLength(EVERY_STEP.length);
  });

  it('is not taken after another set of packages was installed', async () => {
    const root = repository({ '.gitignore': 'node_modules\n' });
    write(root, 'node_modules/.pnpm/lock.yaml', 'older');
    await verify(root);
    write(root, 'node_modules/.pnpm/lock.yaml', 'newer');
    expect((await verify(root)).ran).toHaveLength(EVERY_STEP.length);
  });

  it('is never taken for a step that does not declare its result depends on content alone', async () => {
    const root = repository();
    const steps = STEPS.map(({ contentOnly, ...step }) => step);
    await verify(root, { steps });
    expect((await verify(root, { steps })).ran).toHaveLength(EVERY_STEP.length);
  });

  it('is not recorded when a file was edited and put back while the steps ran', async () => {
    const root = repository();
    await verify(root, {
      during: () => {
        write(root, 'a.test.ts', 'edited');
        write(root, 'a.test.ts', '');
      },
    });
    expect((await verify(root)).ran).toHaveLength(EVERY_STEP.length);
  });

  it.each(['lint', SUITE_STEP_ID])(
    'is dropped by a run that is interrupted while %s runs after lint failed or started',
    async (hanging) => {
      const root = repository();
      await verify(root);
      let reached: () => void = () => undefined;
      const stuck = new Promise<void>((resolve) => {
        reached = resolve;
      });
      void runRemembering(STEPS, {
        root,
        fresh: true,
        wholeAlways: SUITE_STEP_ID,
        concurrency: 1,
        run: runSteps,
        execute: ({ id }) => {
          if (id !== hanging) return Promise.resolve({ code: 0, output: '' });
          reached();
          return new Promise<never>(() => undefined);
        },
      });
      await stuck;
      expect((await verify(root)).ran).toContain('lint');
    },
  );

  it('is dropped by an interrupted run in which the step failed', async () => {
    const root = repository();
    await verify(root);
    let reached: () => void = () => undefined;
    const stuck = new Promise<void>((resolve) => {
      reached = resolve;
    });
    void runRemembering(STEPS, {
      root,
      fresh: true,
      wholeAlways: SUITE_STEP_ID,
      concurrency: 1,
      run: runSteps,
      execute: ({ id }) => {
        if (id === 'lint') return Promise.resolve({ code: 1, output: 'bad' });
        reached();
        return new Promise<never>(() => undefined);
      },
    });
    await stuck;
    const next = await verify(root);
    expect(next.ran[0]).toBe('lint');
  });

  it('is not recorded when the tree changed while the steps ran', async () => {
    const root = repository();
    await verify(root, { during: () => write(root, 'late.ts', '') });
    rmSync(join(root, 'late.ts'));
    expect((await verify(root)).ran).toHaveLength(EVERY_STEP.length);
  });
});

describe('a record that cannot be trusted', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  const rewrite = (root: string, change: (record: string) => string) =>
    writeFileSync(recordPath(root), change(readFileSync(recordPath(root), 'utf8')));
  const aged = new Date(Date.now() - OLD_HOURS * HOUR_MS).toISOString();

  it.each([
    ['missing', (root: string) => rmSync(recordPath(root))],
    ['corrupt', (root: string) => rewrite(root, () => '{"version":')],
    ['not an object', (root: string) => rewrite(root, () => 'null')],
    ['of another version', (root: string) => rewrite(root, (r) => r.replace(':1,', ':0,'))],
    ['old', (root: string) => rewrite(root, (r) => r.replace(/"at":"[^"]+"/g, `"at":"${aged}"`))],
    [
      'without its fields',
      (root: string) => rewrite(root, () => '{"version":1,"steps":{"lint":1}}'),
    ],
  ])('gives a normal full run when it is %s', async (_name, spoil) => {
    const root = repository();
    await verify(root, { red: ['types'] });
    spoil(root);
    const next = await verify(root);
    expect(next.ran).toEqual(['lint', 'types', SUITE_STEP_ID]);
    expect(next.outcomes.map(({ verdict }) => verdict)).toEqual(['passed', 'passed', 'passed']);
  });

  it('is ignored under --fresh, which runs everything from zero', async () => {
    const root = repository();
    await verify(root, { red: [SUITE_STEP_ID] });
    const fresh = await verify(root, { fresh: true });
    expect(fresh.ran).toEqual(['lint', 'types', SUITE_STEP_ID]);
  });

  it('lives in the git folder of its own worktree', async () => {
    const root = repository();
    const other = `${root}-other`;
    git(root, 'worktree', 'add', '-q', other, '-b', 'other');
    await verify(root, { red: ['types'] });
    expect(recordPath(other)).not.toBe(recordPath(root));
    expect((await verify(other)).ran).toHaveLength(EVERY_STEP.length);
    expect(git(root, 'status', '--porcelain')).toBe('');
  });

  it('keeps the failures of two commands that overlap', async () => {
    const root = repository();
    let other: Promise<unknown> | undefined;
    await verify(root, {
      red: ['lint'],
      steps: STEPS.slice(0, 1),
      during: () => {
        other ??= verify(root, { red: ['types'], steps: STEPS.slice(1, 2) });
        return other;
      },
    });
    expect((await verify(root)).ran.slice(0, 2).sort()).toEqual(STATIC_IDS);
    expect(JSON.parse(readFileSync(recordPath(root), 'utf8')).version).toBe(1);
  });
});

describe('the commands', { timeout: SUBPROCESS_TEST_TIMEOUT_MS, concurrent: true }, () => {
  const PNPM = `#!/bin/sh
fail() { echo " FAIL  |unit-node| a.test.ts > x"; exit 1; }
[ "$1" = "run" ] && shift
case "$1" in
  exec) shift 2; echo "$@" >> log; [ -f red ] && fail; exit 0 ;;
  ${SUITE_STEP_ID}) echo suite >> log; [ -f red ] && fail; exit 0 ;;
esac
grep -q "\\"$1\\":" package.json
`;

  function project(): string {
    const scripts = Object.fromEntries(VERIFY_STEPS.map(({ id }) => [id, 'true']));
    const root = repository({
      'package.json': JSON.stringify({ name: 'fixture', private: true, scripts }),
      '.gitignore': 'log\nred\nbin\nlock\n',
      'docs/policy-test-ledger.md': '',
    });
    write(root, 'bin/pnpm', PNPM);
    chmodSync(join(root, 'bin/pnpm'), 0o755);
    return root;
  }

  async function command(root: string, script: string, ...flags: string[]) {
    rmSync(join(root, 'log'), { force: true });
    const env = {
      ...process.env,
      HEAVY_LOCK_FILE: join(root, 'lock'),
      PATH: `${join(root, 'bin')}${delimiter}${process.env.PATH}`,
    };
    const child = spawn(
      process.execPath,
      ['--import', import.meta.resolve('tsx'), join(REPO, 'scripts/ci', script), ...flags],
      { cwd: root, env, stdio: ['ignore', 'pipe', 'inherit'] },
    );
    const [out, [code]] = await Promise.all([text(child.stdout), once(child, 'close')]);
    return { code, out, ran: readFileSync(join(root, 'log'), 'utf8').trim().split('\n') };
  }

  it.for(['verify.ts', 'verify-push.ts'])(
    '%s runs the failed file first, stops while it fails, and --fresh runs everything',
    async (script, { expect }) => {
      const root = project();
      write(root, 'red', '');
      expect((await command(root, script)).ran).toEqual(['suite']);
      const again = await command(root, script);
      expect(again.ran).toEqual(['run a.test.ts']);
      expect(again.code).toBe(1);
      expect(again.out).toContain('reused');
      expect(again.out).not.toContain('a static gate failed first');
      expect((await command(root, script, '--fresh')).out).not.toContain('reused');
      rmSync(join(root, 'red'));
      const fixed = await command(root, script);
      expect(fixed.ran).toEqual(['run a.test.ts', 'suite']);
      expect(fixed.code).toBe(0);
    },
  );
});
