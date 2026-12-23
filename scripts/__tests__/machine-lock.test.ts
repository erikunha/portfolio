import { type ChildProcess, spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { exitCode, runStages } from '../ci/ci-full-run';
import type { Stage } from '../ci/ci-full-stages';
import {
  exitCodeFor,
  lockedSuite,
  renderReport,
  runSteps,
  SUITE_STEP_ID,
  VERIFY_STEPS,
} from '../ci/verify';
import {
  createHeavyLock,
  LOCK_FILE_ENV,
  LOCK_HOLDER_ENV,
  LOCK_WAIT_ENV,
} from '../lib/machine-lock';
import { summaryLines } from '../lib/push-selection';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;
const LINE_TIMEOUT_MS = 30_000;
const HOLDER = 'scripts/__tests__/fixtures/heavy-lock-holder.ts';
const HELD = /^held (\d+) (\d+)$/m;
const WAITING = /waiting up to/;
const REFUSED_EXIT = 3;
const PASSTHROUGH_EXIT = 7;
const CONTENDERS = 3;

const dirs: string[] = [];
const children: { child: ChildProcess; closed: Promise<number | null> }[] = [];
const survivors: number[] = [];

function scratchDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'heavy-lock-'));
  dirs.push(dir);
  return dir;
}

const lockFile = (): string => join(scratchDir(), 'heavy.lock');

function lockEnv(path: string, extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const env = { ...process.env };
  delete env[LOCK_HOLDER_ENV];
  delete env[LOCK_WAIT_ENV];
  delete env.GITHUB_ACTIONS;
  return { ...env, [LOCK_FILE_ENV]: path, ...extra };
}

function contend(env: NodeJS.ProcessEnv, ...args: string[]) {
  const child = spawn(process.execPath, ['--import', 'tsx', HOLDER, ...args], {
    env,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const changes = new EventEmitter();
  let text = '';
  const collect = (chunk: Buffer): void => {
    text += chunk.toString();
    changes.emit('text');
  };
  child.stdout.on('data', collect);
  child.stderr.on('data', collect);
  const closed = new Promise<number | null>((resolve) => child.on('close', resolve));
  children.push({ child, closed });

  const seen = (pattern: RegExp): Promise<RegExpExecArray> =>
    new Promise((resolve, reject) => {
      const check = (): void => {
        const found = pattern.exec(text);
        if (found === null) return;
        stop();
        resolve(found);
      };
      const timer = setTimeout(() => {
        stop();
        reject(new Error(`no ${pattern} within ${LINE_TIMEOUT_MS}ms in: ${text}`));
      }, LINE_TIMEOUT_MS);
      const stop = (): void => {
        clearTimeout(timer);
        changes.off('text', check);
      };
      changes.on('text', check);
      check();
    });

  return {
    pid: child.pid,
    closed,
    seen,
    text: () => text,
    release: () => {
      child.stdin.end();
      return closed;
    },
    kill: () => {
      child.kill('SIGKILL');
      return closed;
    },
  };
}

const alive = (pid: number): boolean => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};

afterEach(async () => {
  const started = children.splice(0);
  for (const { child } of started) child.kill('SIGKILL');
  for (const pid of survivors.splice(0).filter(alive)) process.kill(pid, 'SIGKILL');
  await Promise.all(started.map(({ closed }) => closed));
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('the machine lock between processes', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it('lets simultaneous contenders hold it only one at a time, until every one had it', async () => {
    const env = lockEnv(lockFile());
    let queued = Array.from({ length: CONTENDERS }, () => contend(env));
    let releasedAt = 0;
    while (queued.length > 0) {
      const holder = await Promise.any(queued.map((one) => one.seen(HELD).then(() => one)));
      const others = queued.filter((one) => one !== holder);
      await Promise.all(others.map((one) => one.seen(WAITING)));
      expect(others.filter((one) => HELD.test(one.text()))).toEqual([]);
      expect(Number((await holder.seen(HELD))[2])).toBeGreaterThanOrEqual(releasedAt);
      releasedAt = Date.now();
      expect(await holder.release()).toBe(0);
      queued = others;
    }
  });

  it('tells the waiter who holds it: pid, stage, worktree and since when', async () => {
    const env = lockEnv(lockFile());
    const holder = contend(env);
    await holder.seen(HELD);
    const waiter = contend(env);
    await waiter.seen(WAITING);
    expect(waiter.text()).toMatch(
      new RegExp(`pid ${holder.pid} \\(contender in /.+, since \\d{4}-\\d{2}-\\d{2}T`),
    );
  });

  it('is freed by a SIGKILL of the holder, while a process the holder started lives on', async () => {
    const env = lockEnv(lockFile());
    const holder = contend(env, '0', 'survivor');
    const survivor = Number((await holder.seen(/^survivor (\d+)$/m))[1]);
    survivors.push(survivor);
    await holder.seen(HELD);
    const waiter = contend(env);
    await waiter.seen(WAITING);
    await holder.kill();
    await waiter.seen(HELD);
    expect(alive(survivor)).toBe(true);
  });

  it.each([
    ['inherits the environment', 'nest'],
    ['gets the environment of a ci:full stage', 'nest-stage'],
  ])('lets a nested run that %s go on without waiting for its parent', async (_label, mode) => {
    const holder = contend(lockEnv(lockFile()), '0', mode);
    const [, answer] = await holder.seen(/^nested (\w+)/m);
    expect(answer).toBe('held');
  });

  it('does not trust a marker that names another process than the holder', async () => {
    const path = lockFile();
    await contend(lockEnv(path)).seen(HELD);
    const stale = contend(
      lockEnv(path, { [LOCK_HOLDER_ENV]: String(process.pid), [LOCK_WAIT_ENV]: '0' }),
    );
    expect(await stale.closed).toBe(REFUSED_EXIT);
  });

  it('gives up at the wait limit with a not-run answer and leaves the holder alone', async () => {
    const path = lockFile();
    const holder = contend(lockEnv(path));
    await holder.seen(HELD);
    const impatient = contend(lockEnv(path, { [LOCK_WAIT_ENV]: '1' }));
    expect(await impatient.closed).toBe(REFUSED_EXIT);
    expect(impatient.text()).toMatch(WAITING);
    expect(impatient.text()).toContain('refused not run');
    expect(impatient.text()).toContain(`after 1s by pid ${holder.pid}`);
    expect(await holder.release()).toBe(0);
  });

  it('passes the exit code of the holder through and frees the lock on that exit', async () => {
    const path = lockFile();
    const holder = contend(lockEnv(path), String(PASSTHROUGH_EXIT));
    await holder.seen(HELD);
    expect(await holder.release()).toBe(PASSTHROUGH_EXIT);
    await contend(lockEnv(path, { [LOCK_WAIT_ENV]: '0' })).seen(HELD);
  });

  it('takes no lock on a GitHub runner, and still locks where only CI is set', async () => {
    const path = lockFile();
    await contend(lockEnv(path)).seen(HELD);
    const runner = contend(lockEnv(path, { GITHUB_ACTIONS: 'true', [LOCK_WAIT_ENV]: '0' }));
    await runner.seen(HELD);
    const local = contend(lockEnv(path, { CI: 'true', [LOCK_WAIT_ENV]: '0' }));
    expect(await local.closed).toBe(REFUSED_EXIT);
  });
});

describe('the machine lock without a way to lock', () => {
  it('says that it runs without the lock when the lock tool does not start', async () => {
    const lines: string[] = [];
    const claim = createHeavyLock({
      env: lockEnv(lockFile()),
      tool: { command: join(scratchDir(), 'no-such-tool'), args: () => [] },
      log: (line) => lines.push(line),
    });
    expect(await claim('contender')).toBeUndefined();
    expect(lines.join('\n')).toMatch(/did not start.*Running without it/);
  });

  it('refuses a wait limit that is not a whole number of seconds', async () => {
    const claim = createHeavyLock({ env: lockEnv(lockFile(), { [LOCK_WAIT_ENV]: 'soon' }) });
    await expect(claim('contender')).rejects.toThrow('whole number of seconds');
  });
});

const REFUSAL = 'not run: the heavy lock was not taken';

describe('the callers of the machine lock', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it('reports the unit suite of verify as not run, never as passed, and claims for it alone', async () => {
    const claims: string[] = [];
    const executed: string[] = [];
    const refuse = async (stage: string) => {
      claims.push(stage);
      return REFUSAL;
    };
    const outcomes = await runSteps(VERIFY_STEPS, {
      concurrency: VERIFY_STEPS.length,
      execute: lockedSuite('verify', refuse, async ({ id }) => {
        executed.push(id);
        return { code: 0, output: '' };
      }),
    });
    expect(claims).toEqual([`verify ${SUITE_STEP_ID}`]);
    expect(executed).not.toContain(SUITE_STEP_ID);
    expect(outcomes.find(({ id }) => id === SUITE_STEP_ID)?.verdict).toBe('skipped');
    expect(exitCodeFor(outcomes)).toBe(1);
    expect(renderReport(outcomes)).toContain(REFUSAL);
  });

  it('passes the result of the suite through once the lock is taken', async () => {
    const execute = lockedSuite(
      'verify',
      async () => undefined,
      async () => ({ code: PASSTHROUGH_EXIT, output: 'suite output' }),
    );
    const step = { id: SUITE_STEP_ID, command: 'pnpm test:coverage', needs: [] };
    expect(await execute(step)).toEqual({ code: PASSTHROUGH_EXIT, output: 'suite output' });
  });

  const stage = (id: string, ran: string[], extra: Partial<Stage> = {}): Stage => ({
    id,
    title: id,
    jobs: [],
    mirrors: [],
    steps: [],
    command: () => {
      ran.push(id);
      return { file: 'true', args: [] };
    },
    ...extra,
  });

  const run = (stages: Stage[], claim: (id: string) => Promise<string | undefined>) =>
    runStages({
      stages,
      root: scratchDir(),
      base: 'HEAD',
      keepGoing: true,
      server: { command: { file: 'true', args: [] }, portEnv: 'PORT' },
      log: () => undefined,
      claim,
    });

  it('reports every ci:full stage as not run when the lock is refused, with exit 3', async () => {
    const ran: string[] = [];
    const results = await run([stage('one', ran), stage('two', ran)], async () => REFUSAL);
    expect(ran).toEqual([]);
    expect(results.map(({ verdict, note }) => [verdict, note])).toEqual([
      ['not-run', REFUSAL],
      ['not-run', REFUSAL],
    ]);
    expect(exitCode(results)).toBe(REFUSED_EXIT);
  });

  it('claims the lock only for a ci:full stage that is going to run', async () => {
    const claims: string[] = [];
    const ran: string[] = [];
    await run(
      [stage('absent', ran, { unavailable: () => 'no docker' }), stage('present', ran)],
      async (id) => {
        claims.push(id);
        return undefined;
      },
    );
    expect(claims).toEqual(['present']);
    expect(ran).toEqual(['present']);
  });

  it('says in the pre-push summary that the lock, not a static gate, stopped the suite', () => {
    const lines = summaryLines(
      { mode: 'full', reason: 'x' },
      { changedFiles: 1, suiteRan: false, notRun: true },
    ).join('\n');
    expect(lines).toContain('No unit test ran, because the heavy lock was not free');
    expect(lines).not.toContain('static gate');
  });
});
