import { spawn } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { gatesFor } from '../gates/manifest.ts';
import { runRemembering } from '../lib/failure-record.ts';
import { isMain } from '../lib/is-main.ts';
import { createHeavyLock, type HeavyLockClaim } from '../lib/machine-lock.ts';

export interface VerifyStep {
  id: string;
  command: string;
  needs: readonly string[];
  remediation?: string;
  files?: readonly string[];
  contentOnly?: boolean;
}

export type Verdict = 'passed' | 'failed' | 'skipped' | 'reused';

export interface StepOutcome {
  id: string;
  command: string;
  verdict: Verdict;
  seconds: number;
  output: string;
  remediation?: string;
  notRun?: boolean;
  files?: readonly string[];
}

export interface ExecResult {
  code: number;
  output: string;
  notRun?: boolean;
}

export interface RunOptions {
  concurrency: number;
  execute: (step: VerifyStep) => Promise<ExecResult>;
  onFinish?: (outcome: StepOutcome) => void;
}

export interface VerifyArgs {
  concurrency: number;
  verbose: boolean;
  staticOnly?: boolean;
  fresh?: boolean;
}

export const DEFAULT_CONCURRENCY = 4;
export const SUITE_STEP_ID = 'test:coverage';
export const STATIC_ONLY_NOTICE =
  'Static checks only: the unit suite was not run, so this result does not clear a push.';
export const EXIT = { OK: 0, FAILED: 1, USAGE: 2 } as const;

export const STARTING_ENV: Readonly<NodeJS.ProcessEnv> = { ...process.env };
const PNPM = 'pnpm';
const COMMAND_SEPARATOR = ' ';
const CONCURRENCY_ENV = 'VERIFY_CONCURRENCY';
const CONCURRENCY_FLAG = '--concurrency';
const VERBOSE_FLAG = '--verbose';
const STATIC_FLAG = '--static';
const HELP_FLAG = '--help';
const FRESH_FLAG = '--fresh';
const RERUN_ARGS = ['exec', 'vitest', 'run'];
const SHARD_ENV = 'UNIT_SHARD';
const MS_PER_SECOND = 1000;
const DURATION_DIGITS = 1;
const VERDICT_WIDTH = 7;
const DURATION_WIDTH = 7;
const POSITIVE_INTEGER = /^[1-9]\d*$/;

const isSuite = ({ id }: { id: string }): boolean => id === SUITE_STEP_ID;

const STATIC_STEPS: readonly VerifyStep[] = gatesFor('verify')
  .filter((gate) => !isSuite(gate))
  .map(({ id, command, needs = [], remediation, contentOnly = false }) => ({
    id,
    command,
    needs,
    remediation,
    contentOnly,
  }));

const SUITE_STEPS: readonly VerifyStep[] = gatesFor('verify')
  .filter(isSuite)
  .map(({ id, command, remediation }) => ({
    id,
    command,
    needs: STATIC_STEPS.map((entry) => entry.id),
    remediation,
  }));

export const VERIFY_STEPS: readonly VerifyStep[] = [...STATIC_STEPS, ...SUITE_STEPS];

export function stepsFor({ staticOnly }: Pick<VerifyArgs, 'staticOnly'>): readonly VerifyStep[] {
  return staticOnly ? STATIC_STEPS : VERIFY_STEPS;
}

export function verifyLeaves(steps: readonly VerifyStep[] = VERIFY_STEPS): string[] {
  return steps.map((entry) => entry.command);
}

function assertNeedsResolve(steps: readonly VerifyStep[]): void {
  const seen = new Set<string>();
  for (const entry of steps) {
    for (const need of entry.needs) {
      if (!seen.has(need)) {
        throw new Error(`${entry.id} waits on ${need}, which is not an earlier step`);
      }
    }
    seen.add(entry.id);
  }
}

function elapsedSeconds(startedAt: number): number {
  return (performance.now() - startedAt) / MS_PER_SECOND;
}

async function attempt(entry: VerifyStep, execute: RunOptions['execute']): Promise<StepOutcome> {
  const startedAt = performance.now();
  let result: ExecResult;
  try {
    result = await execute(entry);
  } catch (error) {
    result = { code: EXIT.FAILED, output: error instanceof Error ? error.message : String(error) };
  }
  const ran = result.code === 0 ? 'passed' : 'failed';
  return {
    id: entry.id,
    command: entry.command,
    ...(entry.files === undefined ? {} : { files: entry.files }),
    verdict: result.notRun ? 'skipped' : ran,
    seconds: elapsedSeconds(startedAt),
    output: result.output,
    ...(result.notRun ? { notRun: true } : {}),
    ...(entry.remediation === undefined ? {} : { remediation: entry.remediation }),
  };
}

export async function runSteps(
  steps: readonly VerifyStep[],
  options: RunOptions,
): Promise<StepOutcome[]> {
  assertNeedsResolve(steps);
  const outcomes = new Map<string, StepOutcome>();
  const pending = [...steps];
  const running = new Set<Promise<void>>();

  const settle = (outcome: StepOutcome): void => {
    outcomes.set(outcome.id, outcome);
    options.onFinish?.(outcome);
  };

  const skipBlocked = (): void => {
    for (const entry of [...pending]) {
      const blocker = entry.needs.find((need) => {
        const verdict = outcomes.get(need)?.verdict;
        return verdict === 'failed' || verdict === 'skipped';
      });
      if (blocker === undefined) continue;
      pending.splice(pending.indexOf(entry), 1);
      settle({
        id: entry.id,
        command: entry.command,
        verdict: 'skipped',
        seconds: 0,
        output: `skipped: ${blocker} did not pass`,
      });
    }
  };

  const launchReady = (): void => {
    for (const entry of [...pending]) {
      if (running.size >= options.concurrency) return;
      if (!entry.needs.every((need) => outcomes.get(need)?.verdict === 'passed')) continue;
      pending.splice(pending.indexOf(entry), 1);
      const task: Promise<void> = attempt(entry, options.execute).then((outcome) => {
        running.delete(task);
        settle(outcome);
      });
      running.add(task);
    }
  };

  while (pending.length > 0 || running.size > 0) {
    skipBlocked();
    launchReady();
    if (running.size === 0) break;
    await Promise.race(running);
  }
  return steps.flatMap((entry) => outcomes.get(entry.id) ?? []);
}

export function exitCodeFor(outcomes: readonly StepOutcome[]): number {
  const green = outcomes.every(({ verdict }) => verdict === 'passed' || verdict === 'reused');
  return green ? EXIT.OK : EXIT.FAILED;
}

const formatSeconds = (seconds: number): string => `${seconds.toFixed(DURATION_DIGITS)}s`;

export function renderReport(
  outcomes: readonly StepOutcome[],
  options: { verbose?: boolean } = {},
): string {
  const sections = outcomes
    .filter(
      (outcome) =>
        outcome.verdict === 'failed' || outcome.notRun === true || options.verbose === true,
    )
    .map((outcome) =>
      [
        `--- ${outcome.verdict} ${outcome.command} ---`,
        outcome.output.trim(),
        ...(outcome.verdict === 'failed' && outcome.remediation !== undefined
          ? [`next: ${outcome.remediation}`]
          : []),
      ].join('\n'),
    );
  const rows = outcomes.map((outcome) =>
    `${outcome.verdict.padEnd(VERDICT_WIDTH)} ${formatSeconds(outcome.seconds).padStart(DURATION_WIDTH)}  ${outcome.command}`.trimEnd(),
  );
  const count = (verdict: Verdict): number =>
    outcomes.filter((outcome) => outcome.verdict === verdict).length;
  const reused = count('reused') > 0 ? `, ${count('reused')} reused` : '';
  const summary = `${count('passed')} passed, ${count('failed')} failed, ${count('skipped')} skipped${reused}`;
  const ranStatic = outcomes.some((outcome) => STATIC_STEPS.some(({ id }) => id === outcome.id));
  const notice = ranStatic && !outcomes.some(isSuite) ? [STATIC_ONLY_NOTICE] : [];
  return [...sections, [...rows, '', summary, ...notice].join('\n')].join('\n\n');
}

export function parseVerifyArgs(
  argv: readonly string[],
  env: Record<string, string | undefined>,
): VerifyArgs {
  let concurrency = env[CONCURRENCY_ENV] ?? String(DEFAULT_CONCURRENCY);
  let verbose = false;
  let staticOnly = false;
  let fresh = false;
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    if (flag === VERBOSE_FLAG) verbose = true;
    else if (flag === STATIC_FLAG) staticOnly = true;
    else if (flag === FRESH_FLAG) fresh = true;
    else if (flag === CONCURRENCY_FLAG) {
      index += 1;
      concurrency = argv[index] ?? '';
    } else throw new Error(`unknown argument ${String(flag)}`);
  }
  if (!POSITIVE_INTEGER.test(concurrency)) {
    throw new Error(`${CONCURRENCY_FLAG} needs a positive integer, got "${concurrency}"`);
  }
  return {
    concurrency: Number(concurrency),
    verbose,
    ...(staticOnly ? { staticOnly } : {}),
    ...(fresh ? { fresh } : {}),
  };
}

export function spawnCaptured(
  file: string,
  args: readonly string[],
  env: Readonly<NodeJS.ProcessEnv> = STARTING_ENV,
): Promise<ExecResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { stdio: ['ignore', 'pipe', 'pipe'], env });
    const chunks: Buffer[] = [];
    child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => chunks.push(chunk));
    child.on('error', reject);
    child.on('close', (code) =>
      resolve({ code: code ?? EXIT.FAILED, output: Buffer.concat(chunks).toString('utf8') }),
    );
  });
}

export function runTestFiles(
  files: readonly string[],
  run: readonly string[] = RERUN_ARGS,
): Promise<ExecResult> {
  const env = { ...STARTING_ENV };
  delete env[SHARD_ENV];
  return spawnCaptured(PNPM, [...run, ...files], env);
}

export function executeStep(entry: VerifyStep): Promise<ExecResult> {
  if (entry.files !== undefined) return runTestFiles(entry.files);
  const [file = PNPM, ...args] = entry.command.split(COMMAND_SEPARATOR);
  return spawnCaptured(file, args);
}

export function lockedSuite(
  label: string,
  claim: HeavyLockClaim,
  execute: RunOptions['execute'],
): RunOptions['execute'] {
  return async (step) => {
    const refusal = isSuite(step) ? await claim(`${label} ${step.id}`) : undefined;
    if (refusal === undefined) return execute(step);
    return { code: EXIT.FAILED, output: refusal, notRun: true };
  };
}

export function progressLine(outcome: StepOutcome): string {
  return `[verify] ${outcome.verdict} ${formatSeconds(outcome.seconds)} ${outcome.command}\n`;
}

const HELP = `pnpm verify [--static] [--fresh] [--concurrency <n>] [--verbose]

Runs the static gates in parallel, then the unit tests with coverage, and prints one table.
The unit tests start only when every static gate passes, except that a failed unit run is
tried again first. --static stops before them and
does not clear a push. A failed gate prints its next step.
After a red run, the failed steps and test files run first, before any other step, and the
run stops if they still fail. A static step whose result depends on file content alone and
that passed on an identical tree is reported as reused. The other steps and the unit tests
with coverage are never reused. --fresh ignores the record and runs everything.
A step that waits on a failed step is skipped. Output of a passing step is hidden unless
--verbose is set. VERIFY_CONCURRENCY sets the default (${DEFAULT_CONCURRENCY}).
The unit tests take a lock that every worktree of this user shares, so two heavy runs queue.
HEAVY_LOCK_WAIT_SECONDS limits the wait (default 7200); past it the unit tests are skipped,
not run.

Exit code: 0 every step passed; 1 a step failed or was skipped; 2 bad arguments.`;

async function main(): Promise<number> {
  const argv = process.argv.slice(2);
  if (argv.includes(HELP_FLAG)) {
    process.stdout.write(`${HELP}\n`);
    return EXIT.OK;
  }
  let args: VerifyArgs;
  try {
    args = parseVerifyArgs(argv, process.env);
  } catch (error) {
    process.stderr.write(`verify: ${error instanceof Error ? error.message : String(error)}\n`);
    return EXIT.USAGE;
  }
  const outcomes = await runRemembering(stepsFor(args), {
    root: process.cwd(),
    fresh: args.fresh === true,
    wholeAlways: SUITE_STEP_ID,
    run: runSteps,
    concurrency: args.concurrency,
    execute: lockedSuite('verify', createHeavyLock(), executeStep),
    onFinish: (outcome) => process.stderr.write(progressLine(outcome)),
  });
  process.stdout.write(`\n${renderReport(outcomes, { verbose: args.verbose })}\n`);
  return exitCodeFor(outcomes);
}

if (isMain(import.meta.url)) {
  main().then(
    (code) => process.exit(code),
    (error) => {
      process.stderr.write(`verify: ${error instanceof Error ? error.message : String(error)}\n`);
      process.exit(EXIT.FAILED);
    },
  );
}
