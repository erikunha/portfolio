import { type ChildProcess, spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import type { Socket } from 'node:net';
import { userInfo } from 'node:os';
import { dirname, join } from 'node:path';

export const LOCK_FILE_ENV = 'HEAVY_LOCK_FILE';
export const LOCK_WAIT_ENV = 'HEAVY_LOCK_WAIT_SECONDS';
export const LOCK_HOLDER_ENV = 'HEAVY_LOCK_HOLDER_PID';

const ISOLATED_RUNNER_ENV = 'GITHUB_ACTIONS';
const LOCK_PATH_SEGMENTS = ['.cache', 'erik-portfolio', 'heavy-checks.lock'];
const DEFAULT_WAIT_SECONDS = 2 * 60 * 60;
const WHOLE_SECONDS = /^\d+$/;
const BUSY_EXIT = 75;
const HOLD_UNTIL_PARENT_ENDS = ['/bin/sh', '-c', 'echo held && exec cat >/dev/null'];

interface LockTool {
  command: string;
  args: (path: string, waitSeconds: number) => string[];
}

export type HeavyLockClaim = (stage: string) => Promise<string | undefined>;

interface HeavyLockOptions {
  env?: NodeJS.ProcessEnv;
  tool?: LockTool;
  log?: (line: string) => void;
}

interface LockRun {
  env: NodeJS.ProcessEnv;
  tool: LockTool;
  log: (line: string) => void;
  path: string;
  waitSeconds: number;
}

interface Holder {
  pid: number;
  worktree: string;
  stage: string;
  since: string;
}

interface Grant {
  refusal?: string;
  record?: (stage: string) => void;
}

type Attempt =
  { taken: true } | { code: number | null } | { signal: NodeJS.Signals } | { error: string };

const LOCKF: LockTool = {
  command: '/usr/bin/lockf',
  args: (path, waitSeconds) => ['-s', '-k', '-t', String(waitSeconds), path],
};

const FLOCK: LockTool = {
  command: 'flock',
  args: (path, waitSeconds) => [
    '-E',
    String(BUSY_EXIT),
    ...(waitSeconds === 0 ? ['-n'] : ['-w', String(waitSeconds)]),
    path,
  ],
};

const toStderr = (line: string): void => {
  process.stderr.write(`${line}\n`);
};

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

const isBusy = (attempt: Attempt): boolean => 'code' in attempt && attempt.code === BUSY_EXIT;

function waitSecondsFrom(env: NodeJS.ProcessEnv): number {
  const raw = env[LOCK_WAIT_ENV];
  if (!raw) return DEFAULT_WAIT_SECONDS;
  if (!WHOLE_SECONDS.test(raw)) {
    throw new Error(`${LOCK_WAIT_ENV} needs a whole number of seconds, got "${raw}"`);
  }
  return Number(raw);
}

function letParentExit(holder: ChildProcess): void {
  holder.stdout?.destroy();
  (holder.stdin as Socket).unref();
  holder.unref();
}

function attemptLock({ tool, path }: LockRun, waitSeconds: number): Promise<Attempt> {
  return new Promise((resolve) => {
    const args = [...tool.args(path, waitSeconds), ...HOLD_UNTIL_PARENT_ENDS];
    const child = spawn(tool.command, args, { stdio: ['pipe', 'pipe', 'inherit'] });
    child.on('error', (error) => resolve({ error: error.message }));
    child.on('close', (code, signal) => resolve(signal === null ? { code } : { signal }));
    child.stdout?.once('data', () => {
      letParentExit(child);
      resolve({ taken: true });
    });
  });
}

function holderOf(path: string): Holder | undefined {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as Holder;
  } catch {
    return undefined;
  }
}

function describeHolder(holder: Holder | undefined): string {
  if (holder === undefined) return 'a holder that has not recorded itself';
  return `pid ${holder.pid} (${holder.stage} in ${holder.worktree}, since ${holder.since})`;
}

function unlocked(log: LockRun['log'], why: string): Grant {
  log(
    `heavy lock: ${why}. Running without it, so another heavy run on this machine can overlap this one.`,
  );
  return {};
}

function held({ env, path }: LockRun): Grant {
  env[LOCK_HOLDER_ENV] = String(process.pid);
  const since = new Date().toISOString();
  return {
    record: (stage) => {
      const holder: Holder = { pid: process.pid, worktree: process.cwd(), stage, since };
      writeFileSync(path, JSON.stringify(holder));
    },
  };
}

function refused(run: LockRun, attempt: Attempt): Grant {
  const why =
    'signal' in attempt
      ? `the wait was ended by ${attempt.signal}`
      : `it was still held after ${run.waitSeconds}s by ${describeHolder(holderOf(run.path))}`;
  const refusal = `not run: the heavy lock was not taken, ${why}. Lock file ${run.path}`;
  run.log(`heavy lock: ${refusal}`);
  return { refusal };
}

function settle(run: LockRun, attempt: Attempt): Grant {
  if ('taken' in attempt) return held(run);
  if ('error' in attempt) {
    return unlocked(run.log, `${run.tool.command} did not start (${attempt.error})`);
  }
  if ('code' in attempt && attempt.code !== BUSY_EXIT) {
    return unlocked(run.log, `${run.tool.command} exited ${attempt.code}`);
  }
  return refused(run, attempt);
}

async function contend(run: LockRun): Promise<Grant> {
  const first = await attemptLock(run, 0);
  if (!isBusy(first)) return settle(run, first);
  const holder = holderOf(run.path);
  if (holder !== undefined && String(holder.pid) === run.env[LOCK_HOLDER_ENV]) return {};
  if (run.waitSeconds === 0) return settle(run, first);
  run.log(
    `heavy lock: waiting up to ${run.waitSeconds}s for ${describeHolder(holder)}. Lock file ${run.path}`,
  );
  return settle(run, await attemptLock(run, run.waitSeconds));
}

async function acquire({ env, tool, log }: Required<HeavyLockOptions>): Promise<Grant> {
  if (env[ISOLATED_RUNNER_ENV] === 'true') return {};
  const waitSeconds = waitSecondsFrom(env);
  const path = env[LOCK_FILE_ENV] || join(userInfo().homedir, ...LOCK_PATH_SEGMENTS);
  try {
    mkdirSync(dirname(path), { recursive: true });
  } catch (error) {
    return unlocked(log, `cannot create the folder of ${path} (${messageOf(error)})`);
  }
  return contend({ env, tool, log, path, waitSeconds });
}

export function createHeavyLock({
  env = process.env,
  tool = process.platform === 'darwin' ? LOCKF : FLOCK,
  log = toStderr,
}: HeavyLockOptions = {}): HeavyLockClaim {
  let grant: Promise<Grant> | undefined;
  return async (stage) => {
    grant ??= acquire({ env, tool, log });
    const { refusal, record } = await grant;
    record?.(stage);
    return refusal;
  };
}
