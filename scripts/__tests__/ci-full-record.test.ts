import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { exitCode, parseArgs, type RunnerOptions, runStages } from '../ci/ci-full-run';
import { STAGES, type Stage } from '../ci/ci-full-stages';
import { recordPath } from '../lib/failure-record';

const SUBPROCESS_TEST_TIMEOUT_MS = 30_000;
const SPEC = 'tests/e2e/menu.spec.ts';
const COMPONENT_SPEC = 'components/Menu/Menu.e2e.ts';
const NARROWED = `browser ${SPEC} --pass-with-no-tests`;
const WHOLE = 'browser tests/e2e/';
const ALL = ['unit', 'build', 'size', WHOLE];
const SLEEPER_MS = 12_000;
const RELEASED_WITHIN_SECONDS = 10;
const RED_SPEC = [
  '  ✘  1 [chromium] › e2e/menu.spec.ts:3:1 › opens (1.0s)',
  '  1) [chromium] › e2e/menu.spec.ts:3:1 › opens ──────',
  '',
].join('\n');

const FAKE = `
const { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } = require('node:fs');
const [id, side, ...args] = process.argv.slice(2);
appendFileSync(side + '/ran.log', [id, ...args].join(' ') + '\\n');
if (id === 'build') {
  mkdirSync('.next', { recursive: true });
  writeFileSync('.next/BUILD_ID', 'one');
}
const red = side + '/red-' + id;
if (existsSync(red)) {
  process.stdout.write(readFileSync(red, 'utf8'));
  process.exit(1);
}
`;

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function write(root: string, path: string, content: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), content);
}

interface Project {
  root: string;
  side: string;
  stages: Stage[];
}

function project(): Project {
  const side = mkdtempSync(join(tmpdir(), 'ci-full-record-'));
  dirs.push(side);
  const root = join(side, 'repo');
  mkdirSync(root);
  const git = (...args: string[]) =>
    execFileSync(
      'git',
      ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'core.hooksPath=', ...args],
      { cwd: root },
    );
  write(root, '.gitignore', '.next\n');
  write(root, SPEC, '');
  write(root, COMPONENT_SPEC, '');
  git('init', '-q');
  git('add', '-A');
  git('commit', '-qm', 'base');
  write(side, 'fake.cjs', FAKE);
  const fake = (id: string, extra: Partial<Stage> = {}, args: string[] = []): Stage => ({
    id,
    title: id,
    jobs: [],
    mirrors: [],
    steps: [],
    command: () => ({ file: process.execPath, args: [join(side, 'fake.cjs'), id, side, ...args] }),
    ...extra,
  });
  return {
    root,
    side,
    stages: [
      fake('unit'),
      fake('build', { produces: 'build' }),
      fake('size', { needsBuild: true }),
      fake('browser', { needsBuild: true, specFiles: true }, ['tests/e2e/']),
    ],
  };
}

function red({ side }: Project, id: string, output = ''): void {
  writeFileSync(join(side, `red-${id}`), output);
}

const green = ({ side }: Project, id: string): void => rmSync(join(side, `red-${id}`));

async function run(target: Project, options: Partial<RunnerOptions> = {}) {
  const log = join(target.side, 'ran.log');
  rmSync(log, { force: true });
  const results = await runStages({
    stages: target.stages,
    root: target.root,
    base: 'HEAD',
    keepGoing: false,
    record: { fresh: false },
    server: { command: { file: 'false', args: [] }, portEnv: 'PORT' },
    log: () => undefined,
    ...options,
  });
  const ran = existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : [];
  return { ran, results, code: exitCode(results) };
}

describe('a ci:full run after a red one', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it('starts with the failed stage and its files, then runs every stage whole', async () => {
    const target = project();
    red(target, 'browser', RED_SPEC);
    expect((await run(target)).code).toBe(1);
    green(target, 'browser');
    const second = await run(target);
    expect(second.ran).toEqual([NARROWED, ...ALL]);
    expect(second.results[0]?.note).toBe(`failed files only: ${SPEC}`);
    expect(second.code).toBe(0);
    expect((await run(target)).ran).toEqual(ALL);
  });

  it('runs the build first when the tree changed', async () => {
    const target = project();
    red(target, 'browser', RED_SPEC);
    await run(target);
    green(target, 'browser');
    write(target.root, 'fix.ts', 'one');
    const second = await run(target);
    expect(second.ran).toEqual(['build', NARROWED, 'unit', 'size', WHOLE]);
    expect(second.code).toBe(0);
  });

  it('stops while the failed files still fail, and does not call that a pass', async () => {
    const target = project();
    red(target, 'browser', RED_SPEC);
    await run(target);
    const second = await run(target);
    expect(second.ran).toEqual([NARROWED]);
    expect(second.results.map(({ id, verdict }) => `${id} ${verdict}`)).toEqual([
      'browser failed',
      'unit not-run',
      'build not-run',
      'size not-run',
      'browser not-run',
    ]);
    expect(second.code).toBe(1);
  });

  it('runs a failed stage that names no files whole, and only once', async () => {
    const target = project();
    red(target, 'size');
    await run(target);
    green(target, 'size');
    const second = await run(target);
    expect(second.ran).toEqual(['size', 'unit', 'build', WHOLE]);
    expect(second.code).toBe(0);
  });

  it('finds a component spec that the report names from the test folder', async () => {
    const target = project();
    red(target, 'browser', '  1) [c] › ../components/Menu/Menu.e2e.ts:3:1 › opens ───\n');
    await run(target);
    expect((await run(target)).ran).toEqual([`browser ${COMPONENT_SPEC} --pass-with-no-tests`]);
  });

  it('ignores the record with --fresh', async () => {
    const target = project();
    red(target, 'size');
    await run(target);
    green(target, 'size');
    expect((await run(target, { record: { fresh: true } })).ran).toEqual(ALL);
    expect((await run(target)).ran).toEqual(ALL);
  });

  it('runs in the declared order when the record is corrupt', async () => {
    const target = project();
    red(target, 'size');
    await run(target);
    green(target, 'size');
    writeFileSync(recordPath(target.root), '{"version":1,"steps":');
    const second = await run(target);
    expect(second.ran).toEqual(ALL);
    expect(second.code).toBe(0);
  });

  it('runs in the declared order when the failed stage no longer exists', async () => {
    const target = project();
    red(target, 'size');
    await run(target);
    green(target, 'size');
    const stages = target.stages.filter((stage) => stage.id !== 'size');
    const second = await run({ ...target, stages });
    expect(second.ran).toEqual(['unit', 'build', WHOLE]);
    expect(second.code).toBe(0);
  });

  it('keeps the failure when the run dies after the failed files passed', async () => {
    const target = project();
    red(target, 'browser', RED_SPEC);
    await run(target);
    green(target, 'browser');
    const dies = async (id: string) => {
      if (id === 'unit') throw new Error('interrupted');
      return undefined;
    };
    await expect(run(target, { claim: dies })).rejects.toThrow('interrupted');
    expect((await run(target)).ran).toEqual([NARROWED, ...ALL]);
  });

  it('saves a failure before the next stage starts', async () => {
    const target = project();
    red(target, 'unit');
    const dies = async (id: string) => {
      if (id === 'size') throw new Error('interrupted');
      return undefined;
    };
    await expect(run(target, { claim: dies, keepGoing: true })).rejects.toThrow('interrupted');
    green(target, 'unit');
    expect((await run(target)).ran).toEqual(['unit', 'build', 'size', WHOLE]);
  });

  it('leaves a failed stage outside --only or before --from where it is', async () => {
    const target = project();
    red(target, 'unit');
    await run(target);
    green(target, 'unit');
    expect((await run(target, { only: ['build', 'size'] })).ran).toEqual(['build', 'size']);
    const resumed = await run(target, { from: 'build' });
    expect(resumed.ran).toEqual(['build', 'size', WHOLE]);
    expect(resumed.code).toBe(3);
  });

  it('reports a stage once when the failed pass could not run it', async () => {
    const target = project();
    red(target, 'size');
    await run(target);
    const refused = await run(target, { claim: async () => 'the lock is taken' });
    expect(refused.ran).toEqual([]);
    expect(refused.results.map(({ id }) => id)).toEqual(['unit', 'build', 'size', 'browser']);
    expect(refused.code).toBe(3);
  });
});

describe('a stage whose output is read', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it('ends when a process it left behind still holds the output', async () => {
    const target = project();
    const leaves = `require('node:child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, ${SLEEPER_MS})'], { stdio: 'inherit', detached: true }).unref()`;
    const stages: Stage[] = [
      {
        ...(target.stages[0] as Stage),
        specFiles: true,
        command: () => ({ file: process.execPath, args: ['-e', leaves] }),
      },
    ];
    const { results } = await run({ ...target, stages });
    expect(results[0]?.verdict).toBe('passed');
    expect(results[0]?.seconds).toBeLessThan(RELEASED_WITHIN_SECONDS);
  });
});

describe('the declared stages', () => {
  const ids = (keep: (stage: Stage) => unknown): string[] =>
    STAGES.filter(keep).map((stage) => stage.id);

  it('names the gates that read the build', () => {
    expect(ids((stage) => stage.needsBuild)).toEqual([
      'bundle-check',
      'process-shim',
      'route-js-check',
      'critical-bytes',
      'flight-payload',
      'check:route-table',
    ]);
  });

  it('reads failed spec files from every Playwright stage', () => {
    const playwright = ids((stage) => stage.server === true && !stage.id.startsWith('lhci'));
    expect(ids((stage) => stage.specFiles)).toEqual(playwright);
  });

  it('accepts --fresh', () => {
    expect(parseArgs(['--fresh'], []).fresh).toBe(true);
    expect(parseArgs([], []).fresh).toBeUndefined();
  });
});
