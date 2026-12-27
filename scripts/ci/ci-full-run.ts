import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  closeSync,
  existsSync,
  lstatSync,
  mkdtempSync,
  openSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import type { Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { failedSpecFiles, openStageRecord, type StageRecord } from '../lib/failure-record';
import { gitText } from '../lib/git';
import { type HeavyLockClaim, LOCK_FILE_ENV, LOCK_HOLDER_ENV } from '../lib/machine-lock';
import {
  DEFAULT_LINUX_SCOPE,
  DOCKER,
  escapeSpec,
  LINUX_SCOPES,
  type LinuxScope,
  removeContainer,
  sweepContainers,
} from './ci-full-linux';
import {
  type ContainerSpec,
  DEFAULT_BASE,
  type Exclusion,
  hasBinary,
  NO_TESTS_ALLOWED,
  type ServerSpec,
  type Stage,
  type StageCommand,
  type StageContext,
} from './ci-full-stages';
import { type Workflow, workflowEnvFor } from './ci-workflow';
import { ephemeralPort } from './free-port';

type Verdict = 'passed' | 'partial' | 'failed' | 'not-run';

export interface StageResult {
  id: string;
  title: string;
  verdict: Verdict;
  seconds: number;
  note: string;
}

interface StageOutput {
  result: StageResult;
  output: string;
}

export interface RunnerOptions {
  stages: readonly Stage[];
  root: string;
  base: string;
  from?: string | undefined;
  only?: readonly string[] | undefined;
  keepGoing: boolean;
  server: ServerSpec;
  claim?: HeavyLockClaim;
  record?: { fresh: boolean } | undefined;
  openRecord?: typeof openStageRecord;
  execute?: (stage: Stage) => Promise<StageOutput>;
  workflow?: Workflow;
  stageTimeoutMs?: number;
  killGraceMs?: number;
  readyTimeoutMs?: number;
  log: (line: string) => void;
}

export interface Args {
  base: string;
  from: string | undefined;
  only: string[] | undefined;
  linux: LinuxScope | undefined;
  keepGoing: boolean;
  list: boolean;
  fresh: boolean | undefined;
}

export type Stdio = 'inherit' | { log: string } | { tee: (chunk: string) => void };

export const EXIT = { OK: 0, FAILED: 1, USAGE: 2, NOT_VERIFIED: 3 } as const;

const MS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;
const FAILED = 1;
const SIGNAL_EXIT_BASE = 128;
const SIGTERM_NUMBER = 15;
const SIGNALS: [NodeJS.Signals, number][] = [
  ['SIGHUP', 1],
  ['SIGINT', 2],
  ['SIGTERM', SIGTERM_NUMBER],
];
const READY_TIMEOUT_SECONDS = 90;
const KILL_GRACE_SECONDS = 5;
const REQUEST_TIMEOUT_SECONDS = 5;
const STAGE_TIMEOUT_MS = 2 * 60 * 60 * MS_PER_SECOND;
const READY_TIMEOUT_MS = READY_TIMEOUT_SECONDS * MS_PER_SECOND;
const READY_POLL_MS = 250;
const KILL_GRACE_MS = KILL_GRACE_SECONDS * MS_PER_SECOND;
const STOP_POLL_MS = 25;
const LOCAL_ENV_FILE = /^\.env(\..+)?\.local$/;
const ENV_KEY_LINE = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_.-]*)\s*=/;
const LSOF_PID_PREFIX = 'p';
const LISTENER_PID_FLAG = '-Fp';
const SERVER_ERROR_STATUS = 500;
const ERROR_EXCERPT_LINES = 20;
const MAX_ANCESTRY = 64;
const INIT_PID = 1;
const MIN_PID = 1;
const REQUEST_TIMEOUT_MS = REQUEST_TIMEOUT_SECONDS * MS_PER_SECOND;
const MIN_REQUEST_TIMEOUT_MS = 1;
const STAMP_FILE = '.next/.ci-full-stamp.json';
const BUILD_ID_FILE = '.next/BUILD_ID';
const FIELD_SEPARATOR = '\u0000';
const HASH = 'sha256';
const DURATION_MINUTE_PAD = 2;
const CAPTURED_TAIL_CHARS = 4_000_000;
const RECORD_OWNER = 'ci:full';
const REAPER_FILE = 'ci-full-reaper.ts';
const REAPER_LOST =
  '[ci-full] the process helper is not running, so a killed run may leave processes behind\n';
const SPEC_ARGUMENT_PREFIX = 'tests/';
const FAILED_FILES_NOTE = 'failed files only: ';
const EXECUTED_TEST_LINE = /^\s+[1-9]\d* (?:passed|flaky)\b/m;
const VERDICT_WIDTH = 8;
const DURATION_WIDTH = 7;
const TITLE_WIDTH = 46;
const ALLOWED_ENV_NAMES = [
  'PATH',
  'HOME',
  'USER',
  'LOGNAME',
  'SHELL',
  'TERM',
  'TMPDIR',
  'TZ',
  'CI',
  'LANG',
  'COLORTERM',
  'FORCE_COLOR',
  'NO_COLOR',
  'COREPACK_HOME',
  'PNPM_HOME',
  LOCK_FILE_ENV,
  LOCK_HOLDER_ENV,
];
const ALLOWED_ENV_PREFIXES = ['LC_', 'XDG_', 'PLAYWRIGHT_'];
const DOCKER_CLIENT_ENV_NAMES = ['DOCKER_HOST', 'DOCKER_CONTEXT', 'DOCKER_CONFIG'];
const RUNNER_ENV = { CI: 'true' };

export const activeChildren = new Set<ChildProcess>();
export const pendingContainers = new Set<ContainerSpec>();
let cleanupInstalled = false;

const isAllowedEnvName = (name: string, file: string | undefined): boolean =>
  ALLOWED_ENV_NAMES.includes(name) ||
  ALLOWED_ENV_PREFIXES.some((prefix) => name.startsWith(prefix)) ||
  (file === DOCKER && DOCKER_CLIENT_ENV_NAMES.includes(name));

export function allowedEnv(
  source: Record<string, string | undefined> = process.env,
  file?: string,
): Record<string, string> {
  const allowed: Record<string, string> = {};
  for (const [name, value] of Object.entries(source)) {
    if (value !== undefined && isAllowedEnvName(name, file)) allowed[name] = value;
  }
  return allowed;
}

export const isRunning = (child: ChildProcess): boolean =>
  child.exitCode === null && child.signalCode === null;

function tail(text: string, lines: number): string {
  return text.split('\n').slice(-lines).join('\n');
}

function parentMap(): Map<number, number> {
  const listing = spawnSync('ps', ['-ax', '-o', 'pid=,ppid='], { encoding: 'utf8' });
  const parents = new Map<number, number>();
  for (const line of (listing.stdout ?? '').split('\n')) {
    const [pid, ppid] = line.trim().split(/\s+/).map(Number);
    if (pid !== undefined && ppid !== undefined && Number.isInteger(pid)) parents.set(pid, ppid);
  }
  return parents;
}

function descendantPids(root: number): number[] {
  const parents = parentMap();
  const found = new Set<number>();
  let grew = true;
  while (grew) {
    grew = false;
    for (const [pid, ppid] of parents) {
      if (!found.has(pid) && (ppid === root || found.has(ppid))) {
        found.add(pid);
        grew = true;
      }
    }
  }
  return [...found];
}

function groupMembers(group: number): number[] {
  const listing = spawnSync('ps', ['-ax', '-o', 'pid=,pgid='], { encoding: 'utf8' });
  return (listing.stdout ?? '')
    .split('\n')
    .map((line) => line.trim().split(/\s+/).map(Number))
    .flatMap(([pid, pgid]) =>
      pid !== undefined && pgid === group && Number.isInteger(pid) && pid !== group ? [pid] : [],
    );
}

const groupAlive = (child: ChildProcess | null): boolean =>
  child?.pid !== undefined && (isRunning(child) || groupMembers(child.pid).length > 0);

function signal(pid: number, signalName: NodeJS.Signals): void {
  try {
    process.kill(pid, signalName);
    // biome-ignore lint/suspicious/noEmptyBlockStatements: kill throws for a process that already exited, and a signal sent to a gone process has nothing left to do
  } catch {}
}

export function killGroup(
  child: ChildProcess | null,
  signalName: NodeJS.Signals = 'SIGTERM',
): void {
  if (child?.pid === undefined) return;
  const leader = child.pid;
  const leaderRunning = isRunning(child);
  const survivors = groupMembers(leader);
  if (!leaderRunning && survivors.length === 0) return;
  const roots = leaderRunning ? [leader, ...survivors] : survivors;
  const found = new Set([...survivors, ...roots.flatMap((root) => descendantPids(root))]);
  for (const pid of [...found].reverse()) {
    signal(pid, signalName);
  }
  try {
    process.kill(-leader, signalName);
  } catch {
    if (leaderRunning) {
      try {
        child.kill(signalName);
        // biome-ignore lint/suspicious/noEmptyBlockStatements: kill throws for a child that already exited, and the group kill above already failed, so there is nothing left to stop
      } catch {}
    }
  }
}

async function terminateGroup(
  child: ChildProcess | null,
  graceMs: number = KILL_GRACE_MS,
): Promise<void> {
  if (child === null) return;
  terminating.add(child);
  killGroup(child, 'SIGTERM');
  const deadline = Date.now() + graceMs;
  while (groupAlive(child) && Date.now() < deadline) await sleep(STOP_POLL_MS);
  const killDeadline = Date.now() + graceMs;
  while (groupAlive(child) && Date.now() < killDeadline) {
    killGroup(child, 'SIGKILL');
    await sleep(STOP_POLL_MS);
  }
  if (child.pid !== undefined && !groupAlive(child)) unwatch(child.pid);
}

export function killAllChildren(): void {
  for (const child of activeChildren) killGroup(child, 'SIGKILL');
  activeChildren.clear();
}

export function sweepPendingContainers(): void {
  for (const container of pendingContainers) sweepContainers(container.label);
  pendingContainers.clear();
}

function exitCleanup(): void {
  killAllChildren();
  sweepPendingContainers();
}

let reaper: ChildProcess | undefined;
let reaperLossReported = false;
const watched = new Set<number>();
const terminating = new WeakSet<ChildProcess>();

const tellReaper = (line: string): void => {
  reaper?.stdin?.write(`${line}\n`);
};

function loseReaper(lost: ChildProcess): void {
  if (reaper === lost) reaper = undefined;
  if (reaperLossReported) return;
  reaperLossReported = true;
  process.stderr.write(REAPER_LOST);
}

function startReaper(): ChildProcess {
  const child = spawn(process.execPath, [join(import.meta.dirname, REAPER_FILE)], {
    detached: true,
    stdio: ['pipe', 'ignore', 'ignore'],
  });
  child.unref();
  (child.stdin as Socket | null)?.unref();
  child.on('error', () => loseReaper(child));
  child.on('exit', () => loseReaper(child));
  child.stdin?.on('error', () => loseReaper(child));
  return child;
}

function unwatch(pid: number): void {
  if (watched.delete(pid)) tellReaper(`-${pid}`);
}

function watch(child: ChildProcess): void {
  const { pid } = child;
  if (pid === undefined) return;
  watched.add(pid);
  if (reaper === undefined) {
    reaper = startReaper();
    for (const id of watched) tellReaper(`+${id}`);
  } else {
    tellReaper(`+${pid}`);
  }
  child.on('exit', () => {
    if (terminating.has(child)) return;
    killGroup(child, 'SIGKILL');
    unwatch(pid);
  });
}

function installCleanup(): void {
  if (cleanupInstalled) return;
  cleanupInstalled = true;
  process.on('exit', exitCleanup);
  for (const [signalName, number] of SIGNALS) {
    process.on(signalName, () => process.exit(SIGNAL_EXIT_BASE + number));
  }
}

export function childEnv(
  options: {
    file?: string | undefined;
    env: Record<string, string>;
    workflow?: Record<string, string> | undefined;
    blank?: Record<string, string> | undefined;
    unset?: readonly string[] | undefined;
  },
  source: Record<string, string | undefined> = process.env,
): NodeJS.ProcessEnv {
  const inherited: Record<string, string> = {
    ...allowedEnv(source, options.file),
    ...RUNNER_ENV,
    ...options.workflow,
  };
  for (const name of options.unset ?? []) delete inherited[name];
  return { ...inherited, ...options.blank, ...options.env } as NodeJS.ProcessEnv;
}

function forwardOutput(
  child: ChildProcess,
  tee: (chunk: string) => void,
  releaseMs: number = KILL_GRACE_MS,
): void {
  const forwarded = [
    [child.stdout, process.stdout],
    [child.stderr, process.stderr],
  ] as const;
  for (const [source, target] of forwarded) {
    source?.setEncoding('utf8').on('data', tee).pipe(target, { end: false });
  }
  child.on('exit', () => {
    const release = setTimeout(() => {
      for (const [source] of forwarded) source?.destroy();
    }, releaseMs);
    child.on('close', () => clearTimeout(release));
  });
}

export function startTracked(
  file: string,
  args: string[],
  options: {
    cwd: string;
    env: Record<string, string>;
    workflow?: Record<string, string> | undefined;
    blank?: Record<string, string>;
    unset?: readonly string[] | undefined;
    stdio: Stdio;
    releaseMs?: number | undefined;
  },
): ChildProcess {
  installCleanup();
  const { stdio } = options;
  const logFd = typeof stdio === 'object' && 'log' in stdio ? openSync(stdio.log, 'a') : undefined;
  const output = typeof stdio === 'object' && 'tee' in stdio ? 'pipe' : (logFd ?? 'inherit');
  const env = childEnv({ ...options, file });
  const child = spawn(file, args, {
    cwd: options.cwd,
    env,
    stdio: ['ignore', output, output],
    detached: true,
  });
  if (logFd !== undefined) closeSync(logFd);
  if (typeof stdio === 'object' && 'tee' in stdio)
    forwardOutput(child, stdio.tee, options.releaseMs);
  activeChildren.add(child);
  watch(child);
  child.on('close', () => activeChildren.delete(child));
  child.on('error', () => activeChildren.delete(child));
  return child;
}

export function envKeyNames(text: string): string[] {
  return text.split('\n').flatMap((line) => {
    const key = ENV_KEY_LINE.exec(line)?.[1];
    return key === undefined ? [] : [key];
  });
}

export function localEnvBlanks(root: string): Record<string, string> {
  const blanks: Record<string, string> = {};
  for (const file of readdirSync(root).filter((name) => LOCAL_ENV_FILE.test(name))) {
    for (const key of envKeyNames(readFileSync(join(root, file), 'utf8'))) blanks[key] = '';
  }
  return blanks;
}

function listenerPids(port: number): number[] | null {
  const listing = spawnSync('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', LISTENER_PID_FLAG], {
    encoding: 'utf8',
  });
  if (listing.error !== undefined) return null;
  return listing.stdout
    .split('\n')
    .filter((line) => line.startsWith(LSOF_PID_PREFIX))
    .map((line) => Number(line.slice(LSOF_PID_PREFIX.length)))
    .filter((pid) => Number.isInteger(pid) && pid >= MIN_PID);
}

function startedBy(pid: number, ancestor: number, parents: Map<number, number>): boolean {
  let current: number | undefined = pid;
  for (
    let depth = 0;
    current !== undefined && current > INIT_PID && depth < MAX_ANCESTRY;
    depth++
  ) {
    if (current === ancestor) return true;
    current = parents.get(current);
  }
  return false;
}

export async function waitForOwnServer(options: {
  url: string;
  port: number;
  child: ChildProcess;
  timeoutMs: number;
  pollMs: number;
  logPath?: string;
}): Promise<void> {
  const { child, port } = options;
  const deadline = Date.now() + options.timeoutMs;
  const excerpt = () => {
    try {
      return `\n${tail(readFileSync(options.logPath ?? '', 'utf8'), ERROR_EXCERPT_LINES)}`;
    } catch {
      return '';
    }
  };
  while (Date.now() < deadline) {
    if (child.exitCode !== null || child.signalCode !== null) {
      throw new Error(
        `the server exited with code ${child.exitCode ?? child.signalCode} before it answered on :${port}${excerpt()}`,
      );
    }
    const requestTimeoutMs = Math.max(
      MIN_REQUEST_TIMEOUT_MS,
      Math.min(REQUEST_TIMEOUT_MS, deadline - Date.now()),
    );
    const response = await fetch(options.url, {
      signal: AbortSignal.timeout(requestTimeoutMs),
    }).catch(() => null);
    if (response !== null && response.status < SERVER_ERROR_STATUS) {
      const listeners = listenerPids(port);
      if (listeners === null) {
        throw new Error(`cannot tell which process answers on :${port} (lsof is not available)`);
      }
      const parents = parentMap();
      if (
        child.pid !== undefined &&
        listeners.some((pid) => startedBy(pid, child.pid ?? 0, parents))
      )
        return;
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, options.pollMs));
  }
  throw new Error(
    `:${port} did not answer from the server this run started; the answering process is not the server this run started${excerpt()}`,
  );
}

interface Tree {
  head: string;
  diff: string;
  untracked: string[];
}

interface Stamp {
  fingerprint: string;
  buildId: string;
}

function contentHash(path: string): string {
  const stat = lstatSync(path);
  const fileBytes = stat.isFile() ? readFileSync(path) : Buffer.alloc(0);
  const bytes = stat.isSymbolicLink() ? Buffer.from(readlinkSync(path)) : fileBytes;
  return createHash(HASH).update(bytes).digest('hex');
}

export function readTree(cwd: string, head: string): Tree {
  const untracked = gitText(['ls-files', '-o', '--exclude-standard', '-z'], { cwd, trim: false })
    .split(FIELD_SEPARATOR)
    .filter(Boolean);
  return {
    head,
    diff: gitText(['diff', 'HEAD', '--binary'], { cwd, trim: false }),
    untracked: untracked.map((path) => `${path}${FIELD_SEPARATOR}${contentHash(join(cwd, path))}`),
  };
}

export function fingerprint(tree: Tree): string {
  return createHash(HASH)
    .update([tree.head, tree.diff, [...tree.untracked].sort().join('\n')].join(FIELD_SEPARATOR))
    .digest('hex');
}

export const stampText = (stamp: Stamp): string => JSON.stringify(stamp);

export function checkStamp(
  raw: string | undefined,
  current: { fingerprint: string; buildId: string | undefined },
): { valid: boolean; reason: string } {
  if (raw === undefined) {
    return {
      valid: false,
      reason: 'the existing .next has no build stamp; run the build stage first',
    };
  }
  let stamp: Partial<Stamp>;
  try {
    stamp = JSON.parse(raw) as Partial<Stamp>;
  } catch {
    return { valid: false, reason: 'the build stamp is unreadable; run the build stage again' };
  }
  if (stamp.fingerprint !== current.fingerprint) {
    return {
      valid: false,
      reason: 'the existing .next was built from another tree (commit or edits differ)',
    };
  }
  if (current.buildId === undefined || stamp.buildId !== current.buildId) {
    return { valid: false, reason: 'the .next build id changed after the stamp was written' };
  }
  return { valid: true, reason: '' };
}

const readIfPresent = (path: string): string | undefined =>
  existsSync(path) ? readFileSync(path, 'utf8') : undefined;

function currentFingerprint(root: string): string {
  const head = gitText(['rev-parse', 'HEAD'], { cwd: root });
  return fingerprint(readTree(root, head));
}

function writeBuildStamp(root: string): string | undefined {
  const buildId = readIfPresent(join(root, BUILD_ID_FILE));
  if (buildId === undefined) return `the build wrote no ${BUILD_ID_FILE}`;
  writeFileSync(
    join(root, STAMP_FILE),
    stampText({ fingerprint: currentFingerprint(root), buildId }),
  );
  return undefined;
}

function verifyBuild(root: string): void {
  const buildId = readIfPresent(join(root, BUILD_ID_FILE));
  if (buildId === undefined) {
    throw new Error('no production build in .next; run the build stage first');
  }
  const check = checkStamp(readIfPresent(join(root, STAMP_FILE)), {
    fingerprint: currentFingerprint(root),
    buildId,
  });
  if (!check.valid) throw new Error(check.reason);
}

export function rebuildCommand({ id, selectionFlag, recordScope }: Stage, base: string): string {
  const comparesWithBase = recordScope?.(base) !== recordScope?.(DEFAULT_BASE);
  const baseFlag = comparesWithBase ? `--base ${base}` : undefined;
  return ['pnpm ci:full', selectionFlag, baseFlag, `--only build,${id}`].filter(Boolean).join(' ');
}

function verifyBuildFor(stage: Stage, { root, base }: RunnerOptions): void {
  try {
    verifyBuild(root);
  } catch (error) {
    throw new Error(`${errorMessage(error)}. Run: ${rebuildCommand(stage, base)}`);
  }
}

const sleep = (ms: number) => new Promise((resolveWait) => setTimeout(resolveWait, ms));

async function stopServer(server: ChildProcess | null, graceMs?: number): Promise<void> {
  if (server === null) return;
  await terminateGroup(server, graceMs);
  activeChildren.delete(server);
}

interface ChildOutcome {
  code: number;
  timedOut: boolean;
  error?: string;
}

interface StageRun {
  options: RunnerOptions;
  workDir: string;
  blank: Record<string, string>;
  workflow: Record<string, string>;
  capture?: ((chunk: string) => void) | undefined;
}

interface StageResources {
  server: ChildProcess | null;
  container?: ContainerSpec | undefined;
}

const colorEnv = (run: StageRun): Record<string, string> =>
  run.capture !== undefined && process.stdout.isTTY ? { FORCE_COLOR: '1' } : {};

function runChild(command: StageCommand, run: StageRun): Promise<ChildOutcome> {
  return new Promise((resolveOutcome) => {
    const child = startTracked(command.file, command.args, {
      cwd: run.options.root,
      env: { ...colorEnv(run), ...command.env },
      workflow: run.workflow,
      blank: run.blank,
      unset: command.unset,
      stdio: run.capture === undefined ? 'inherit' : { tee: run.capture },
      releaseMs: run.options.killGraceMs,
    });
    let timedOut = false;
    let termination: Promise<void> | undefined;
    const timer = setTimeout(() => {
      timedOut = true;
      termination = terminateGroup(child, run.options.killGraceMs);
    }, run.options.stageTimeoutMs ?? STAGE_TIMEOUT_MS);
    child.on('error', (error) => {
      clearTimeout(timer);
      resolveOutcome({ code: FAILED, timedOut: false, error: error.message });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      const settle = () => resolveOutcome({ code: code ?? FAILED, timedOut });
      if (termination === undefined) settle();
      else {
        termination.then(settle, (error: unknown) => {
          throw error;
        });
      }
    });
  });
}

const readsBuild = (stage: Stage): boolean => stage.server === true || stage.needsBuild === true;

const elapsed = (started: number): number => (Date.now() - started) / MS_PER_SECOND;

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

async function startStageServer(
  stage: Stage,
  base: StageContext,
  run: StageRun,
  resources: StageResources,
): Promise<StageContext> {
  const { options, workDir, blank, workflow } = run;
  const port = await ephemeralPort();
  const ctx = { ...base, port, origin: `http://localhost:${port}` };
  const logPath = join(workDir, `server-${stage.id}.log`);
  const { command, portEnv } = options.server;
  const server = startTracked(command.file, command.args, {
    cwd: options.root,
    env: { ...command.env, [portEnv]: String(port) },
    workflow,
    blank,
    stdio: { log: logPath },
  });
  resources.server = server;
  try {
    await waitForOwnServer({
      url: ctx.origin,
      port,
      child: server,
      timeoutMs: options.readyTimeoutMs ?? READY_TIMEOUT_MS,
      pollMs: READY_POLL_MS,
      logPath,
    });
  } catch (error) {
    throw new Error(`the server did not become ready: ${errorMessage(error)}`);
  }
  return ctx;
}

function outcomeProblem(outcome: ChildOutcome): string | undefined {
  if (outcome.timedOut) return 'timed out and was killed';
  if (outcome.error !== undefined) return outcome.error;
  return outcome.code === 0 ? undefined : `exit code ${outcome.code}`;
}

async function executeStage(
  stage: Stage,
  run: StageRun,
  resources: StageResources,
): Promise<string | undefined> {
  const { options, workDir, blank, workflow } = run;
  let ctx: StageContext = {
    root: options.root,
    base: options.base,
    port: null,
    origin: null,
    workDir,
    workflowEnv: workflow,
    blank,
    fresh: options.record?.fresh === true,
  };
  if (readsBuild(stage)) verifyBuildFor(stage, options);
  if (stage.server === true && !stage.containerServer) {
    ctx = await startStageServer(stage, ctx, run, resources);
  }
  stage.prepare?.(ctx);
  const command = stage.command(ctx);
  resources.container = command.container;
  if (command.container !== undefined) pendingContainers.add(command.container);
  const problem = outcomeProblem(await runChild(command, run));
  if (problem !== undefined || stage.produces !== 'build') return problem;
  return writeBuildStamp(options.root);
}

async function releaseResources(
  { server, container }: StageResources,
  graceMs?: number,
): Promise<void> {
  await stopServer(server, graceMs);
  if (container !== undefined) {
    removeContainer(container.name);
    pendingContainers.delete(container);
  }
}

async function runStage(stage: Stage, run: StageRun): Promise<StageResult> {
  const started = Date.now();
  const result = (verdict: Verdict, note: string): StageResult => ({
    id: stage.id,
    title: stage.title,
    verdict,
    seconds: elapsed(started),
    note,
  });
  const resources: StageResources = { server: null };
  try {
    const problem = await executeStage(stage, run, resources);
    return problem === undefined ? result('passed', '') : result('failed', problem);
  } catch (error) {
    return result('failed', errorMessage(error));
  } finally {
    await releaseResources(resources, run.options.killGraceMs);
  }
}

function unavailableReason(
  stage: Stage,
  options: RunnerOptions,
  workDir: string,
): string | undefined {
  return stage.unavailable?.({
    root: options.root,
    base: options.base,
    port: null,
    origin: null,
    workDir,
  });
}

function notSelected(stage: Stage, options: RunnerOptions): boolean {
  return options.only !== undefined && !options.only.includes(stage.id);
}

function skipReason(
  stage: Stage,
  options: RunnerOptions,
  workDir: string,
  progress: { beforeFrom: boolean; firstFailure: string | undefined },
): string | undefined {
  if (progress.beforeFrom) return `before --from ${options.from}`;
  if (notSelected(stage, options)) return 'not selected by --only';
  if (progress.firstFailure !== undefined && !options.keepGoing) {
    return `after the failure of ${progress.firstFailure}`;
  }
  if (stage.requires !== undefined && !hasBinary(stage.requires)) {
    return `${stage.requires} is not installed`;
  }
  return unavailableReason(stage, options, workDir);
}

function stageWorkflowEnv(stage: Stage, options: RunnerOptions): Record<string, string> {
  if (options.workflow === undefined) return {};
  const { env, notReproduced } = workflowEnvFor(options.workflow, stage.jobs);
  if (notReproduced.length > 0) {
    options.log(`not-reproduced workflow env for ${stage.id}: ${notReproduced.join(', ')}`);
  }
  return env;
}

const skipped = (stage: Stage, note: string): StageResult => ({
  id: stage.id,
  title: stage.title,
  verdict: 'not-run',
  seconds: 0,
  note,
});

const recordId = (stage: Stage, base: string): string =>
  stage.recordScope === undefined ? stage.id : `${stage.id}@${stage.recordScope(base)}`;

function failedFirst(
  options: RunnerOptions,
  selected: readonly Stage[],
  record: StageRecord | undefined,
): Stage[] {
  const failed = selected.filter(
    (stage) => record?.failedFiles(recordId(stage, options.base)) !== undefined,
  );
  if (!failed.some(readsBuild)) return failed;
  return selected.filter((stage) => stage.produces === 'build' || failed.includes(stage));
}

function narrowed(stage: Stage, files: readonly string[]): Stage {
  return {
    ...stage,
    command: (ctx) => {
      const command = stage.command(ctx);
      const kept = command.args.filter((arg) => !arg.startsWith(SPEC_ARGUMENT_PREFIX));
      return { ...command, args: [...kept, ...files.map(escapeSpec), NO_TESTS_ALLOWED] };
    },
  };
}

interface Progress {
  options: RunnerOptions;
  workDir: string;
  blank: Record<string, string>;
  record: StageRecord | undefined;
  fromIndex: number;
  firstFailure: string | undefined;
}

async function runCapturing(stage: Stage, progress: Progress): Promise<StageOutput> {
  const { options, workDir, blank } = progress;
  if (options.execute) return options.execute(stage);
  let output = '';
  const capture = (chunk: string): void => {
    output = `${output}${chunk}`.slice(-CAPTURED_TAIL_CHARS);
  };
  const workflow = stageWorkflowEnv(stage, options);
  const run = { options, workDir, blank, workflow };
  const result = await runStage(stage, stage.specFiles ? { ...run, capture } : run);
  return { result, output };
}

function remember(
  stage: Stage,
  { result, output }: { result: StageResult; output: string },
  files: readonly string[],
  { record, options }: Progress,
): void {
  const id = recordId(stage, options.base);
  if (result.verdict === 'passed') record?.passed(id);
  if (result.verdict !== 'failed') return;
  const found = failedSpecFiles(output, options.root);
  record?.failed(id, found.length > 0 ? found : files);
}

function narrowedVerdict({ result, output }: { result: StageResult; output: string }): Verdict {
  if (result.verdict !== 'passed') return result.verdict;
  return EXECUTED_TEST_LINE.test(stripVTControlCharacters(output)) ? 'partial' : 'not-run';
}

async function attempt(
  stage: Stage,
  files: readonly string[],
  progress: Progress,
): Promise<StageResult> {
  const { options, workDir, fromIndex, firstFailure } = progress;
  const index = options.stages.indexOf(stage);
  const reason = skipReason(stage, options, workDir, {
    beforeFrom: index < fromIndex,
    firstFailure,
  });
  const claimed = reason === undefined && options.claim ? await options.claim(stage.id) : reason;
  if (claimed !== undefined) return skipped(stage, claimed);
  options.log(`stage ${index + 1}/${options.stages.length}: ${stage.id}`);
  const target = files.length > 0 ? narrowed(stage, files) : stage;
  const ran = await runCapturing(target, progress);
  const verdict = files.length > 0 ? narrowedVerdict(ran) : ran.result.verdict;
  const outcome = { ...ran, result: { ...ran.result, verdict } };
  remember(stage, outcome, files, progress);
  if (verdict === 'failed') progress.firstFailure ??= stage.id;
  if (files.length === 0) return outcome.result;
  if (verdict === 'not-run') {
    options.log(`${stage.id}: the failed files ran no test, so the stage runs whole`);
  }
  const note = [`${FAILED_FILES_NOTE}${files.join(' ')}`, outcome.result.note];
  return { ...outcome.result, note: note.filter(Boolean).join('; ') };
}

interface Turn {
  stage: Stage;
  files: readonly string[];
  first: boolean;
}

function turns(
  options: RunnerOptions,
  selected: readonly Stage[],
  record: StageRecord | undefined,
): Turn[] {
  const failed = failedFirst(options, selected, record).map((stage) => ({
    stage,
    files: stage.specFiles ? (record?.failedFiles(recordId(stage, options.base)) ?? []) : [],
    first: true,
  }));
  return [...failed, ...options.stages.map((stage) => ({ stage, files: [], first: false }))];
}

function recordOf({ root, record, openRecord = openStageRecord }: RunnerOptions) {
  return record && openRecord(root, record.fresh, RECORD_OWNER);
}

export async function runStages(options: RunnerOptions): Promise<StageResult[]> {
  const { stages } = options;
  const fromIndex =
    options.from === undefined ? 0 : stages.findIndex((stage) => stage.id === options.from);
  if (fromIndex < 0) {
    throw new Error(`unknown stage ${options.from}; stages: ${stages.map((s) => s.id).join(', ')}`);
  }
  const workDir = mkdtempSync(join(tmpdir(), 'ci-full-'));
  const record = recordOf(options);
  const blank = localEnvBlanks(options.root);
  const progress: Progress = {
    options,
    workDir,
    blank,
    record,
    fromIndex,
    firstFailure: undefined,
  };
  const selected = stages.filter(
    (stage, index) => index >= fromIndex && !notSelected(stage, options),
  );
  const results: StageResult[] = [];
  const done = new Set<Stage>();
  for (const { stage, files, first } of turns(options, selected, record)) {
    if (!first && done.has(stage)) continue;
    const result = await attempt(stage, files, progress);
    if (first && result.verdict === 'not-run') continue;
    results.push(result);
    if (first && files.length === 0) done.add(stage);
  }
  if (results.every((result) => result.verdict === 'passed' || result.verdict === 'partial')) {
    rmSync(workDir, { recursive: true, force: true });
  } else {
    options.log(`logs and reports: ${workDir}`);
  }
  return results;
}

export function formatDuration(seconds: number): string {
  if (seconds < SECONDS_PER_MINUTE) return `${seconds.toFixed(1)}s`;
  const minutes = Math.floor(seconds / SECONDS_PER_MINUTE);
  const rest = Math.floor(seconds % SECONDS_PER_MINUTE);
  return `${minutes}m${String(rest).padStart(DURATION_MINUTE_PAD, '0')}s`;
}

export function renderTable(
  results: readonly StageResult[],
  exclusions: readonly Exclusion[],
): string {
  const row = (verdict: string, duration: string, title: string, note: string): string =>
    `${verdict.padEnd(VERDICT_WIDTH)} ${duration.padStart(DURATION_WIDTH)}  ${title.padEnd(TITLE_WIDTH)} ${note}`.trimEnd();
  const lines = [
    ...results.map((result) =>
      row(
        result.verdict,
        result.verdict === 'not-run' ? '' : formatDuration(result.seconds),
        result.title,
        result.note,
      ),
    ),
    ...exclusions.map((entry) => row('not-run', '', entry.id, entry.reason)),
  ];
  const count = (verdict: Verdict): number =>
    results.filter((result) => result.verdict === verdict).length;
  const notRun = count('not-run') + exclusions.length;
  const partial = count('partial') > 0 ? `${count('partial')} partial, ` : '';
  lines.push(
    '',
    `${count('passed')} passed, ${count('failed')} failed, ${partial}${notRun} not-run`,
  );
  return lines.join('\n');
}

export function exitCode(results: readonly StageResult[]): number {
  if (results.some((result) => result.verdict === 'failed')) return EXIT.FAILED;
  if (results.some((result) => result.verdict === 'not-run')) return EXIT.NOT_VERIFIED;
  return EXIT.OK;
}

const ONLY_FLAG = '--only';
const LINUX_FLAG = '--linux';
const LINUX_FLAG_PREFIX = `${LINUX_FLAG}=`;

function linuxScope(flag: string): LinuxScope {
  const scope = flag.slice(LINUX_FLAG_PREFIX.length);
  const known = LINUX_SCOPES.find((candidate) => candidate === scope);
  if (known === undefined) {
    throw new Error(`unknown linux scope ${scope}; scopes: ${LINUX_SCOPES.join(', ')}`);
  }
  return known;
}

function flagValue(argv: readonly string[], index: number, flag: string): string {
  const next = argv[index + 1];
  if (next === undefined || next.startsWith('--')) throw new Error(`${flag} needs a value`);
  return next;
}

const VALUE_FLAGS = new Map<string, (args: Args, value: () => string) => void>([
  [
    '--base',
    (args, value) => {
      args.base = value();
    },
  ],
  [
    '--from',
    (args, value) => {
      args.from = value();
    },
  ],
  [
    ONLY_FLAG,
    (args, value) => {
      if (args.only !== undefined) throw new Error(`${ONLY_FLAG} given twice`);
      args.only = value().split(',');
    },
  ],
]);

function setLinux(args: Args, flag: string): void {
  if (args.linux !== undefined) throw new Error(`${LINUX_FLAG} given twice`);
  args.linux = flag === LINUX_FLAG ? DEFAULT_LINUX_SCOPE : linuxScope(flag);
}

function assertKnownStages(args: Args, stageIds: readonly string[]): void {
  for (const id of [args.from, ...(args.only ?? [])]) {
    if (id !== undefined && !stageIds.includes(id)) {
      throw new Error(`unknown stage ${id}; stages: ${stageIds.join(', ')}`);
    }
  }
}

export function parseArgs(argv: readonly string[], stageIds: readonly string[]): Args {
  const args: Args = {
    base: DEFAULT_BASE,
    from: undefined,
    only: undefined,
    linux: undefined,
    keepGoing: false,
    list: false,
    fresh: undefined,
  };
  for (let index = 0; index < argv.length; index++) {
    const flag = argv[index] as string;
    const assign = VALUE_FLAGS.get(flag);
    if (assign !== undefined) {
      assign(args, () => flagValue(argv, index, flag));
      index++;
    } else if (flag === '--keep-going') args.keepGoing = true;
    else if (flag === '--list') args.list = true;
    else if (flag === '--fresh') args.fresh = true;
    else if (flag === LINUX_FLAG || flag.startsWith(LINUX_FLAG_PREFIX)) setLinux(args, flag);
    else throw new Error(`unknown argument ${flag}`);
  }
  assertKnownStages(args, stageIds);
  return args;
}
