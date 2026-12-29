import { readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { text } from 'node:stream/consumers';
import { createVitest } from 'vitest/node';
import { runRemembering, stoppedOnFailure } from '../lib/failure-record.ts';
import { isMain } from '../lib/is-main.ts';
import { createHeavyLock } from '../lib/machine-lock.ts';
import {
  type ChangedFile,
  fullReasonFor,
  LEDGER_PATH,
  parseRefUpdates,
  type Range,
  readerFiles,
  readerPattern,
  resolveRange,
  type Selection,
  selectionFrom,
  summaryLines,
  uncommittedWarning,
} from '../lib/push-selection.ts';
import {
  EXIT,
  type ExecResult,
  executeStep,
  exitCodeFor,
  lockedSuite,
  parseVerifyArgs,
  progressLine,
  type RunOptions,
  renderReport,
  runSteps,
  runTestFiles,
  type StepOutcome,
  SUITE_STEP_ID,
  stepsFor,
  VERIFY_STEPS,
  type VerifyStep,
} from './verify.ts';

const STDIN_FLAG = '--stdin';
const PLAN_FLAG = '--plan';
const STATIC_FLAG = '--static';
const HELP_FLAG = '--help';
const POLICY_PROJECT = 'policy';
const SELECTED_RUN = ['exec', 'vitest', 'run'];
const STOPPED_NOTICE = 'The rest did not run, because what failed before still fails.';

const HELP = `pnpm verify:push [${STDIN_FLAG}] [${PLAN_FLAG}] [--fresh] [--concurrency <n>] [--verbose]

Runs every static gate, then only the unit test files a change can affect. The change is
the commits since the remote sha of each pre-push ref line (${STDIN_FLAG}), or since the merge
base with origin/main, plus uncommitted files. It runs the full suite when that set is
not certain. ${PLAN_FLAG} prints the selection and runs nothing.

After a red run, the failed steps and test files run first, before any other step, and the
run stops if they still fail. A static step whose result depends on file content alone and
that passed on an identical tree is reported as reused. The other steps and the unit tests
for the change are never reused. --fresh ignores the record and runs everything.

A selected run skips coverage. GitHub Actions checks coverage before merge.
The unit tests take the machine lock pnpm verify takes; a wait past its limit leaves them not run.
Exit code: 0 every step passed; 1 a step failed or was skipped; 2 bad arguments.`;

async function selectSpecs(files: readonly ChangedFile[], root: string): Promise<Selection> {
  const pattern = readerPattern(readFileSync(join(root, LEDGER_PATH), 'utf8'));
  const readers = readerFiles(pattern, { cwd: root });
  const vitest = await createVitest('test', { root, run: true, watch: false });
  try {
    const paths = (specs: ReadonlyArray<{ moduleId: string }>): string[] =>
      specs.map((spec) => relative(root, spec.moduleId));
    const relatedTo = async (related: readonly string[]): Promise<string[]> => {
      vitest.config.related = related.map((file) => resolve(root, file));
      return paths(await vitest.getRelevantTestSpecifications());
    };
    const all = await vitest.globTestSpecifications();
    const loadedForEveryTest = new Set(
      [vitest, ...vitest.projects].flatMap((scope) => [
        ...[scope.config.globalSetup, scope.config.setupFiles].flat(),
        ...scope.vite.config.configFileDependencies,
      ]),
    );
    const changed = files.map((file) => file.path);
    const sources = readers.filter((file) => !loadedForEveryTest.has(resolve(root, file)));
    const changedSpecs = await relatedTo(changed);
    vitest.config.forceRerunTriggers = [];
    return selectionFrom({
      all: paths(all),
      policy: paths(all.filter((spec) => spec.project.name === POLICY_PROJECT)),
      changed: changedSpecs,
      reading: await relatedTo([...changed, ...sources]),
    });
  } finally {
    await vitest.close();
  }
}

async function selectionFor(range: Range, root: string): Promise<Selection> {
  if (range.kind === 'full') return { mode: 'full', reason: range.reason };
  const reason = fullReasonFor(range.files);
  if (reason !== undefined) return { mode: 'full', reason };
  try {
    return await selectSpecs(range.files, root);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return { mode: 'full', reason: `the selection failed (${detail})` };
  }
}

export function runSelected(
  files: readonly string[],
  run: readonly string[] = SELECTED_RUN,
): Promise<ExecResult> {
  return runTestFiles(files, run);
}

const suiteStep = (): VerifyStep[] =>
  VERIFY_STEPS.filter((step) => step.id === SUITE_STEP_ID).map((step) => ({
    ...step,
    command: 'unit tests for the pushed change',
  }));

function suiteCommand(selection: Selection): string {
  if (selection.mode === 'full') {
    return VERIFY_STEPS.find((step) => step.id === SUITE_STEP_ID)?.command ?? '';
  }
  return `pnpm ${SELECTED_RUN.join(' ')} (${selection.files.length} selected files)`;
}

function runSuite(selection: Selection): Promise<ExecResult> {
  if (selection.mode === 'selected') return runSelected(selection.files);
  return executeStep({ id: SUITE_STEP_ID, command: suiteCommand(selection), needs: [] });
}

function planText(range: Range, selection: Selection): string {
  const changed = range.kind === 'changes' ? range.files : [];
  return [
    ...changed.map((file) => `changed ${file.status} ${file.path}`),
    ...(selection.mode === 'selected' ? selection.files.map((file) => `test ${file}`) : []),
    '',
    ...summaryLines(selection, { changedFiles: changed.length, suiteRan: true }),
  ].join('\n');
}

const isSelectedSuite = ({ id, verdict, files }: StepOutcome): boolean =>
  id === SUITE_STEP_ID && files === undefined && verdict !== 'reused';

function pushExecutor(selecting: Promise<Selection>): RunOptions['execute'] {
  return lockedSuite('verify:push', createHeavyLock(), async (step) => {
    if (step.id !== SUITE_STEP_ID || step.files !== undefined) return executeStep(step);
    const selection = await selecting;
    process.stderr.write(`[verify:push] running ${suiteCommand(selection)}\n`);
    return runSuite(selection);
  });
}

async function main(): Promise<number> {
  const argv = process.argv.slice(2);
  if (argv.includes(HELP_FLAG)) {
    process.stdout.write(`${HELP}\n`);
    return EXIT.OK;
  }
  let args: ReturnType<typeof parseVerifyArgs>;
  try {
    const rest = argv.filter((flag) => flag !== STDIN_FLAG && flag !== PLAN_FLAG);
    if (rest.includes(STATIC_FLAG)) throw new Error(`use pnpm verify ${STATIC_FLAG}`);
    args = parseVerifyArgs(rest, process.env);
  } catch (error) {
    process.stderr.write(`verify:push: ${error instanceof Error ? error.message : error}\n`);
    return EXIT.USAGE;
  }
  const root = process.cwd();
  const updates = argv.includes(STDIN_FLAG) ? parseRefUpdates(await text(process.stdin)) : null;
  const range = resolveRange(updates, { cwd: root });
  const selecting = selectionFor(range, root);
  const warning = uncommittedWarning({ cwd: root });
  if (argv.includes(PLAN_FLAG)) {
    process.stdout.write(`${planText(range, await selecting)}\n`);
    return EXIT.OK;
  }
  const labelled = async (outcome: StepOutcome): Promise<StepOutcome> =>
    isSelectedSuite(outcome) ? { ...outcome, command: suiteCommand(await selecting) } : outcome;
  const outcomes = await runRemembering([...stepsFor({ staticOnly: true }), ...suiteStep()], {
    root,
    fresh: args.fresh === true,
    wholeAlways: SUITE_STEP_ID,
    run: runSteps,
    concurrency: args.concurrency,
    execute: pushExecutor(selecting),
    onFinish: (outcome) => {
      if (outcome.id !== SUITE_STEP_ID) process.stderr.write(progressLine(outcome));
    },
  });
  const report = await Promise.all(outcomes.map(labelled));
  const stopped = stoppedOnFailure(outcomes);
  const lines = summaryLines(await selecting, {
    changedFiles: range.kind === 'changes' ? range.files.length : 0,
    suiteRan: stopped || outcomes.some((o) => isSelectedSuite(o) && o.verdict !== 'skipped'),
    notRun: outcomes.some((o) => o.notRun === true),
  });
  const summary = stopped ? [...lines, STOPPED_NOTICE] : lines;
  process.stdout.write(`\n${renderReport(report, { verbose: args.verbose })}\n\n`);
  process.stdout.write(`${[...summary, ...warning].join('\n')}\n`);
  return exitCodeFor(outcomes);
}

if (isMain(import.meta.url)) {
  main().then(
    (code) => process.exit(code),
    (error) => {
      process.stderr.write(`verify:push: ${error instanceof Error ? error.message : error}\n`);
      process.exit(EXIT.FAILED);
    },
  );
}
