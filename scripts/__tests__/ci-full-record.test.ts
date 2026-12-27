import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { escapeSpec } from '../ci/ci-full-linux';
import {
  exitCode,
  parseArgs,
  type RunnerOptions,
  rebuildCommand,
  renderTable,
  runStages,
} from '../ci/ci-full-run';
import { linuxStages, STAGES, type Stage, type StageContext } from '../ci/ci-full-stages';
import { failedSpecFiles, recordPath, type StageRecord } from '../lib/failure-record';

const SUBPROCESS_TEST_TIMEOUT_MS = 30_000;
const REPORTER_FIXTURE = 'playwright-list-failure.txt';
const SPEC = 'tests/e2e/menu.spec.ts';
const COMPONENT_SPEC = 'components/Menu/Menu.e2e.ts';
const ROUTE_SPEC = 'app/(en)/page/Menu.e2e.ts';
const FILL_SPEC = 'tests/e2e/journeys/contact-autofill.spec.ts';
const NARROWED = `browser ${escapeSpec(SPEC)} --pass-with-no-tests`;
const WHOLE = 'browser tests/e2e/';
const ALL = ['unit', 'build', 'size', WHOLE];
const SLEEPER_MS = 12_000;
const RELEASE_MS = 100;
const RELEASED_WITHIN_SECONDS = 10;
const PASSED = '  1 passed (1.0s)\n';
const RED_SPEC = [
  '  ✘  1 [chromium] › e2e/menu.spec.ts:3:1 › opens (1.0s)',
  '  1) [chromium] › e2e/menu.spec.ts:3:1 › opens ──────',
  '',
].join('\n');
const RED_ROUTE_SPEC = `  1) [c] › ../${ROUTE_SPEC}:3:1 › opens \n`;
const RED_COMPONENT_SPEC = '  1) [c] › ../components/Menu/Menu.e2e.ts:3:1 › opens ───\n';

const FAKE = `
const { appendFileSync, existsSync, mkdirSync, writeFileSync } = require('node:fs');
const [id, side] = process.argv.slice(2);
appendFileSync(side + '/ran.log', id + '\\n');
if (id === 'build') {
  mkdirSync('.next', { recursive: true });
  writeFileSync('.next/BUILD_ID', 'one');
}
process.exit(existsSync(side + '/red-' + id) ? 1 : 0);
`;

let side = '';
let root = '';

function write(base: string, path: string, content: string): void {
  mkdirSync(dirname(join(base, path)), { recursive: true });
  writeFileSync(join(base, path), content);
}

beforeAll(() => {
  side = mkdtempSync(join(tmpdir(), 'ci-full-record-'));
  root = join(side, 'repo');
  for (const spec of [SPEC, COMPONENT_SPEC, ROUTE_SPEC, FILL_SPEC]) write(root, spec, '');
  write(root, '.gitignore', '.next\n');
  write(side, 'fake.cjs', FAKE);
  const git = (...args: string[]) =>
    execFileSync(
      'git',
      ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'core.hooksPath=', ...args],
      { cwd: root },
    );
  git('init', '-q');
  git('add', '-A');
  git('commit', '-qm', 'base');
});

afterEach(() => rmSync(recordPath(root), { force: true }));

afterAll(() => rmSync(side, { recursive: true, force: true }));

const stage = (id: string, extra: Partial<Stage> = {}, args: string[] = []): Stage => ({
  id,
  title: id,
  jobs: [],
  mirrors: [],
  steps: [],
  command: () => ({ file: process.execPath, args: [join(side, 'fake.cjs'), id, side, ...args] }),
  ...extra,
});

const declared = (): Stage[] => [
  stage('unit'),
  stage('build', { produces: 'build' }),
  stage('size', { needsBuild: true }),
  stage('browser', { needsBuild: true, specFiles: true }, ['tests/e2e/']),
];

const context = (): StageContext => ({
  root,
  base: 'HEAD',
  port: null,
  origin: null,
  workDir: '',
});

const options = (overrides: Partial<RunnerOptions>): RunnerOptions => ({
  stages: declared(),
  root,
  base: 'HEAD',
  keepGoing: false,
  record: { fresh: false },
  server: { command: { file: 'false', args: [] }, portEnv: 'PORT' },
  log: () => undefined,
  ...overrides,
});

interface Target {
  stages: Stage[];
  failures: Map<string, readonly string[]>;
  red: Map<string, string>;
  empty: Set<string>;
}

const target = (): Target => ({
  stages: declared(),
  failures: new Map(),
  red: new Map(),
  empty: new Set(),
});

const remembered = (failures: Target['failures']): StageRecord => ({
  failedFiles: (id) => failures.get(id),
  failed: (id, files) => {
    failures.set(id, files);
  },
  passed: (id) => {
    failures.delete(id);
  },
});

async function run(project: Target, overrides: Partial<RunnerOptions> = {}) {
  const ran: string[] = [];
  const results = await runStages(
    options({
      stages: project.stages,
      openRecord: (_root, fresh) => {
        if (fresh) project.failures.clear();
        return remembered(project.failures);
      },
      execute: async ({ id, title, command }) => {
        const args = command(context()).args.slice(3);
        ran.push([id, ...args].join(' '));
        const failure = project.red.get(id);
        const verdict = failure === undefined ? ('passed' as const) : ('failed' as const);
        const output = failure ?? (project.empty.has(id) ? '' : PASSED);
        return { result: { id, title, verdict, seconds: 0, note: '' }, output };
      },
      ...overrides,
    }),
  );
  return { ran, results, code: exitCode(results) };
}

const verdicts = (results: Awaited<ReturnType<typeof runStages>>): string[] =>
  results.map(({ id, verdict }) => `${id} ${verdict}`);

const dieAt = (stageId: string) => async (id: string) => {
  if (id === stageId) throw new Error('interrupted');
  return undefined;
};

describe('a ci:full run after a red one', () => {
  it('starts with the failed stage and its files, then runs every stage whole', async () => {
    const project = target();
    project.red.set('browser', RED_SPEC);
    expect((await run(project)).code).toBe(1);
    project.red.clear();
    const second = await run(project);
    expect(second.ran).toEqual(['build', NARROWED, 'unit', 'size', WHOLE]);
    expect(second.results[1]?.note).toBe(`failed files only: ${SPEC}`);
    expect(second.code).toBe(0);
    expect((await run(project)).ran).toEqual(ALL);
  });

  it('stops while the failed files still fail, and does not call that a pass', async () => {
    const project = target();
    project.red.set('browser', RED_SPEC);
    await run(project);
    const second = await run(project);
    expect(second.ran).toEqual(['build', NARROWED]);
    expect(verdicts(second.results)).toEqual([
      'build passed',
      'browser failed',
      'unit not-run',
      'size not-run',
      'browser not-run',
    ]);
    expect(second.code).toBe(1);
  });

  it('builds before a failed build gate, and runs a stage that names no files once', async () => {
    const project = target();
    project.red.set('size', '');
    await run(project);
    project.red.clear();
    const second = await run(project);
    expect(second.ran).toEqual(['build', 'size', 'unit', WHOLE]);
    expect(second.code).toBe(0);
  });

  it('finds a component spec that the report names from the test folder', async () => {
    const project = target();
    project.red.set('browser', RED_COMPONENT_SPEC);
    await run(project);
    expect((await run(project)).ran).toEqual([
      'build',
      `browser ${escapeSpec(COMPONENT_SPEC)} --pass-with-no-tests`,
    ]);
  });

  it('ignores the record with --fresh', async () => {
    const project = target();
    project.red.set('size', '');
    await run(project);
    project.red.clear();
    expect((await run(project, { record: { fresh: true } })).ran).toEqual(ALL);
    expect((await run(project)).ran).toEqual(ALL);
  });

  it('runs in the declared order when the failed stage no longer exists', async () => {
    const project = target();
    project.red.set('size', '');
    await run(project);
    project.red.clear();
    project.stages = project.stages.filter(({ id }) => id !== 'size');
    const second = await run(project);
    expect(second.ran).toEqual(['unit', 'build', WHOLE]);
    expect(second.code).toBe(0);
  });

  it('keeps the failure when the run dies after the failed files passed', async () => {
    const project = target();
    project.red.set('browser', RED_SPEC);
    await run(project);
    project.red.clear();
    await expect(run(project, { claim: dieAt('unit') })).rejects.toThrow('interrupted');
    expect((await run(project)).ran).toEqual(['build', NARROWED, 'unit', 'size', WHOLE]);
  });

  it('saves a failure before the next stage starts', async () => {
    const project = target();
    project.red.set('unit', '');
    await expect(run(project, { claim: dieAt('size'), keepGoing: true })).rejects.toThrow(
      'interrupted',
    );
    project.red.clear();
    expect((await run(project)).ran).toEqual(['unit', 'build', 'size', WHOLE]);
  });

  it('leaves a failed stage outside --only or before --from where it is', async () => {
    const project = target();
    project.red.set('unit', '');
    await run(project);
    project.red.clear();
    expect((await run(project, { only: ['build', 'size'] })).ran).toEqual(['build', 'size']);
    const resumed = await run(project, { from: 'build' });
    expect(resumed.ran).toEqual(['build', 'size', WHOLE]);
    expect(resumed.code).toBe(3);
  });

  it('reports a stage once when the failed pass could not run it', async () => {
    const project = target();
    project.red.set('size', '');
    await run(project);
    const refused = await run(project, { claim: async () => 'the lock is taken' });
    expect(refused.ran).toEqual([]);
    expect(refused.results.map(({ id }) => id)).toEqual(['unit', 'build', 'size', 'browser']);
    expect(refused.code).toBe(3);
  });
});

describe('a run that covers less than the one that failed', () => {
  it('escapes a spec path, which Playwright reads as a pattern', async () => {
    const project = target();
    project.red.set('browser', RED_ROUTE_SPEC);
    await run(project);
    expect((await run(project)).ran).toEqual([
      'build',
      `browser ${escapeSpec(ROUTE_SPEC)} --pass-with-no-tests`,
    ]);
  });

  it('reports a passing narrowed run as partial, never as passed', async () => {
    const project = target();
    project.red.set('browser', RED_SPEC);
    await run(project);
    project.red.clear();
    const second = await run(project);
    expect(verdicts(second.results)).toEqual([
      'build passed',
      'browser partial',
      'unit passed',
      'size passed',
      'browser passed',
    ]);
    expect(renderTable(second.results, [])).toContain('4 passed, 0 failed, 1 partial, 0 not-run');
    expect(second.code).toBe(0);
  });

  it('gives no row to a narrowed run that executed no test, and keeps the failure', async () => {
    const project = target();
    project.red.set('browser', RED_SPEC);
    await run(project);
    project.red.clear();
    project.empty.add('browser');
    await expect(run(project, { claim: dieAt('unit') })).rejects.toThrow('interrupted');
    const next = await run(project);
    expect(next.ran).toEqual(['build', NARROWED, 'unit', 'size', WHOLE]);
    expect(next.results.map(({ id }) => id)).toEqual(['build', 'unit', 'size', 'browser']);
  });

  it('keeps the failure of a wider scope when a narrower one passes', async () => {
    const project = target();
    const scoped = (scope: string): Target => ({
      ...project,
      stages: project.stages.map((entry) =>
        entry.id === 'size' ? { ...entry, recordScope: () => scope } : entry,
      ),
    });
    project.red.set('size', '');
    await run(scoped('all'));
    project.red.clear();
    await run(scoped('gate'));
    project.red.set('size', '');
    expect((await run(scoped('all'))).ran).toEqual(['build', 'size']);
  });

  it('keys a Linux stage by its scope and a commit range by its base', () => {
    const scopes = (['gate', 'changed', 'all'] as const).map((scope) =>
      linuxStages(scope)[0]?.recordScope?.('origin/main'),
    );
    expect(new Set(scopes).size).toBe(scopes.length);
    const commitlint = STAGES.find((entry) => entry.id === 'commitlint');
    expect(commitlint?.recordScope?.('HEAD~1')).not.toBe(commitlint?.recordScope?.('origin/main'));
  });

  it('names a rebuild command that selects the stage, with the flag its scope needs', () => {
    const commandOf = (entry: Stage | undefined, base = 'origin/main') =>
      entry && rebuildCommand(entry, base);
    expect(commandOf(STAGES.find((entry) => entry.id === 'bundle-check'))).toBe(
      'pnpm ci:full --only build,bundle-check',
    );
    expect(commandOf(linuxStages('all')[0])).toBe(
      'pnpm ci:full --linux=all --only build,linux-e2e-webkit-desktop',
    );
    expect(commandOf(linuxStages('changed')[0], 'HEAD~3')).toBe(
      'pnpm ci:full --linux=changed --base HEAD~3 --only build,linux-e2e-webkit-desktop',
    );
    expect(commandOf(linuxStages('all')[0], 'HEAD~3')).not.toContain('--base');
    expect(
      commandOf(
        STAGES.find((entry) => entry.id === 'bundle-check'),
        'HEAD~3',
      ),
    ).not.toContain('--base');
  });

  it('passes --fresh on to the verify chain', () => {
    const ciLocal = STAGES.find((entry) => entry.id === 'ci-local');
    expect(ciLocal?.command({ ...context(), fresh: true }).args).toEqual(['ci:local', '--fresh']);
    expect(ciLocal?.command(context()).args).toEqual(['ci:local']);
  });

  it('reads the spec file from a failure header the list reporter printed', () => {
    const output = readFileSync(join(import.meta.dirname, 'fixtures', REPORTER_FIXTURE), 'utf8');
    expect(failedSpecFiles(output, root)).toEqual([FILL_SPEC]);
  });
});

describe('a run with real processes', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  const ran = (): string[] => {
    const log = join(side, 'ran.log');
    const lines = readFileSync(log, 'utf8').trim().split('\n');
    rmSync(log);
    return lines;
  };
  const failedOnDisk = (): string[] =>
    Object.keys(JSON.parse(readFileSync(recordPath(root), 'utf8')).steps);

  it('records on disk, refuses an older build for a gate alone, then builds first', async () => {
    const seen: (boolean | undefined)[] = [];
    const [unit, build, size] = declared() as [Stage, Stage, Stage];
    const spied: Stage = {
      ...unit,
      command: (ctx) => {
        seen.push(ctx.fresh);
        return unit.command(ctx);
      },
    };
    const stages = [spied, build, size];
    write(side, 'red-size', '');
    const first = await runStages(options({ stages, record: { fresh: true } }));
    expect(exitCode(first)).toBe(1);
    expect(ran()).toEqual(['unit', 'build', 'size']);
    expect(failedOnDisk()).toEqual(['ci:full/size']);
    rmSync(join(side, 'red-size'));
    write(root, 'fix.ts', 'one');
    const gateOnly = await runStages(options({ stages, only: ['size'] }));
    expect(exitCode(gateOnly)).toBe(1);
    expect(gateOnly.find((result) => result.verdict === 'failed')?.note).toMatch(
      /another tree.*pnpm ci:full --only build,size$/,
    );
    expect(failedOnDisk()).toEqual(['ci:full/size']);
    const whole = await runStages(options({ stages }));
    expect(exitCode(whole)).toBe(0);
    expect(ran()).toEqual(['build', 'size', 'unit']);
    expect(failedOnDisk()).toEqual([]);
    expect(seen).toEqual([true, false]);
    rmSync(join(root, 'fix.ts'));
  });

  const recordOfSize = (files: unknown[]): string =>
    JSON.stringify({
      version: 1,
      steps: {
        'ci:full/size': {
          status: 'failed',
          at: new Date().toISOString(),
          commit: 'c',
          identity: 'i',
          files,
        },
      },
    });

  it.each([
    ['is not JSON', '{"version":1,"steps":'],
    ['holds a file that is not a string', recordOfSize([1])],
    ['holds an empty file name', recordOfSize([''])],
    ['names the whole tree', recordOfSize(['.'])],
  ])('runs in the declared order when the record %s', async (_case, content) => {
    writeFileSync(recordPath(root), content);
    const results = await runStages(options({ stages: [stage('unit'), stage('size')] }));
    expect(exitCode(results)).toBe(0);
    expect(ran()).toEqual(['unit', 'size']);
  });

  it('ignores the record on disk with --fresh', async () => {
    const stages = declared().slice(0, 3);
    write(side, 'red-size', '');
    await runStages(options({ stages }));
    expect(failedOnDisk()).toEqual(['ci:full/size']);
    ran();
    rmSync(join(side, 'red-size'));
    await runStages(options({ stages, record: { fresh: true } }));
    expect(ran()).toEqual(['unit', 'build', 'size']);
  });

  it('has the failure on disk before the next stage starts', async () => {
    write(side, 'red-unit', '');
    const stages = [stage('unit'), stage('size')];
    const interrupted = runStages(options({ stages, keepGoing: true, claim: dieAt('size') }));
    await expect(interrupted).rejects.toThrow('interrupted');
    expect(failedOnDisk()).toEqual(['ci:full/unit']);
    rmSync(join(side, 'red-unit'));
    ran();
  });

  const holding = (code: number, printed: string): Stage => {
    const leaves = `process.stdout.write(${JSON.stringify(printed)}); require('node:child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, ${SLEEPER_MS})'], { stdio: 'inherit', detached: true }).unref(); process.exitCode = ${code}`;
    return stage('browser', {
      specFiles: true,
      command: () => ({ file: process.execPath, args: ['-e', leaves] }),
    });
  };

  it('passes a stage that left a process holding its output', async () => {
    const stages = [holding(0, PASSED)];
    const results = await runStages(options({ stages, killGraceMs: RELEASE_MS }));
    expect(results[0]?.verdict).toBe('passed');
    expect(results[0]?.seconds).toBeLessThan(RELEASED_WITHIN_SECONDS);
  });

  it('reads the output of a stage that left a process holding it', async () => {
    const stages = [holding(1, RED_SPEC)];
    const results = await runStages(options({ stages, killGraceMs: RELEASE_MS }));
    expect(results[0]?.seconds).toBeLessThan(RELEASED_WITHIN_SECONDS);
    const saved = JSON.parse(readFileSync(recordPath(root), 'utf8')).steps['ci:full/browser'];
    expect(saved.files).toEqual([SPEC]);
  });
});

describe('the declared stages', () => {
  const ids = (keep: (entry: Stage) => unknown): string[] =>
    STAGES.filter(keep).map((entry) => entry.id);

  it('names the gates that read the build', () => {
    expect(ids((entry) => entry.needsBuild)).toEqual([
      'bundle-check',
      'process-shim',
      'route-js-check',
      'critical-bytes',
      'flight-payload',
      'check:route-table',
    ]);
  });

  it('reads failed spec files from every Playwright stage, and runs a Linux stage whole', () => {
    const playwright = ids((entry) => entry.server === true && !entry.id.startsWith('lhci'));
    expect(ids((entry) => entry.specFiles)).toEqual(playwright);
    expect(linuxStages('all').filter((entry) => entry.specFiles)).toEqual([]);
  });

  it('accepts --fresh', () => {
    expect(parseArgs(['--fresh'], []).fresh).toBe(true);
    expect(parseArgs([], []).fresh).toBeUndefined();
  });
});
