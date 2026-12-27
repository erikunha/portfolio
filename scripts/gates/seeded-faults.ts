import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripVTControlCharacters } from 'node:util';
import ts from '@typescript/typescript6';
import type { TestModule } from 'vitest/node';
import { z } from 'zod';
import { gitText } from '../lib/git.ts';
import { isMain } from '../lib/is-main.ts';
import { isTestPath, OUTSIDE_A_TEST } from '../lib/test-evidence.ts';
import { treeFingerprint } from '../lib/tree-fingerprint.ts';

export interface RunOutcome {
  status: number | null;
  output: string;
  signal?: NodeJS.Signals | null;
  report?: unknown;
}

type RunTests = (targets: readonly string[], stopped: AbortSignal) => Promise<RunOutcome>;

interface Deadlines {
  cleanRunMs: number;
  faultedFloorMs: number;
}

type Deadline = (limitMs: number) => AbortSignal;

interface MainOptions {
  deadlines?: Deadlines;
  deadline?: Deadline;
  cwd?: string;
  run?: RunTests;
  log?: (line: string) => void;
  err?: (line: string) => void;
}

const CLEAN_RUN_DEADLINE_MS = 600_000;
const FAULTED_RUN_DEADLINE_FLOOR_MS = 120_000;
const FAULTED_RUN_DEADLINE_PER_CLEAN_RUN = 5;
const MS_PER_SECOND = 1000;
const EXIT_OK = 0;
const EXIT_LOST = 1;
const EXIT_INFRA = 2;
const FIRST_SIGNAL_EXIT_CODE = 128;
const ARGV_OFFSET = 2;
const RUN_ARGS = 3;
const COMPARE_ARGS = 3;
const COMPARE_COMMAND = 'compare';
const SCRIPT_FILE = /\.[cm]?[jt]sx?$/;
const JSON_FILE = /\.json$/;
const STOP_SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;
const FAULT_REPORT_ENV = 'SEEDED_FAULTS_REPORT';
const REPORTER = fileURLToPath(import.meta.url);
const VITEST_RELATED = [
  'exec',
  'vitest',
  'related',
  '--run',
  '--testTimeout=30000',
  '--passWithNoTests=false',
  `--reporter=${REPORTER}`,
];
const TIMEOUT_ERRORS: ReadonlySet<string> = new Set(['TestTimeoutError', 'HookTimeoutError']);
const FINISHED_STATES: ReadonlySet<string> = new Set(['passed', 'failed', 'skipped']);
const RUN_REASONS: ReadonlySet<string> = new Set(['passed', 'failed']);
const PASSED = 'passed';
const FAILED = 'failed';
const EXIT_TESTS_FAILED = 1;
const CAUGHT = 'caught';
const MISSED = 'missed';
const USAGE =
  'usage: seeded-faults <list.json> <scope.txt> <result.json> | seeded-faults compare <before.json> <after.json>';

const faultSchema = z
  .object({
    id: z.string().min(1),
    kind: z.string(),
    file: z.string().min(1),
    old: z.string().min(1),
    new: z.string(),
    occurrence: z.number().int().nonnegative().nullable(),
  })
  .refine((fault) => fault.old !== fault.new);

const listSchema = z.object({
  module: z.string(),
  faults: z
    .array(faultSchema)
    .min(1)
    .refine((faults) => new Set(faults.map(({ id }) => id)).size === faults.length),
});

const outcomeSchema = z.object({ hash: z.string().min(1), verdict: z.enum([CAUGHT, MISSED]) });

const resultSchema = z.object({
  run: z.string().min(1),
  tree: z.string().min(1),
  tests: z.string().min(1),
  scope: z.array(z.string()).min(1),
  faults: z.record(z.string(), outcomeSchema).refine((faults) => Object.keys(faults).length > 0),
});

const problemsSchema = z.array(z.object({ name: z.string(), message: z.string() }));
const testSchema = z.object({ name: z.string(), state: z.string(), errors: problemsSchema });
const moduleSchema = z.object({
  file: z.string(),
  state: z.string(),
  errors: problemsSchema,
  tests: z.array(testSchema),
});
const runReportSchema = z.object({
  reason: z.string(),
  unhandled: problemsSchema,
  modules: z.array(moduleSchema),
});

type RunReport = z.infer<typeof runReportSchema>;
type TestModuleReport = z.infer<typeof moduleSchema>;

export type Measurement =
  | { kind: 'passed' }
  | { kind: 'failed'; tests: readonly string[] }
  | { kind: 'not-measured'; why: string };

type Fault = z.infer<typeof faultSchema>;
type Outcomes = z.infer<typeof resultSchema>['faults'];

interface Seed {
  id: string;
  file: string;
  path: string;
  hash: string;
  original: Buffer;
  edited: string;
}

interface Session {
  scope: readonly string[];
  run: RunTests;
  interrupted: AbortSignal;
  deadlines: Deadlines;
  deadline: Deadline;
}

function readJson<T>(cwd: string, path: string, schema: z.ZodType<T>): T {
  try {
    return schema.parse(JSON.parse(readFileSync(resolve(cwd, path), 'utf8')));
  } catch (cause) {
    throw new Error(`invalid file ${path}`, { cause });
  }
}

function readScope(cwd: string, path: string): string[] {
  const full = resolve(cwd, path);
  const files = existsSync(full)
    ? readFileSync(full, 'utf8')
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean)
    : [];
  if (files.length === 0 || !files.every((file) => existsSync(resolve(cwd, file))))
    throw new Error(`invalid file ${path}`);
  return files;
}

function replaced(content: string, { old, new: next, occurrence }: Fault): string | null {
  const parts = content.split(old);
  const matches = parts.length - 1;
  if (occurrence === null ? matches !== 1 : occurrence >= matches) return null;
  const cut = (occurrence ?? 0) + 1;
  return `${parts.slice(0, cut).join(old)}${next}${parts.slice(cut).join(old)}`;
}

function parses(file: string, content: string): boolean {
  if (JSON_FILE.test(file)) {
    try {
      JSON.parse(content);
      return true;
    } catch {
      return false;
    }
  }
  if (!SCRIPT_FILE.test(file)) return true;
  const { diagnostics = [] } = ts.transpileModule(content, {
    fileName: file,
    reportDiagnostics: true,
    compilerOptions: {
      allowJs: true,
      jsx: ts.JsxEmit.Preserve,
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ESNext,
    },
  });
  return diagnostics.length === 0;
}

function hashOf(content: string, { file, old, new: next, occurrence }: Fault): string {
  return createHash('sha256')
    .update(JSON.stringify([file, content, old, next, occurrence]))
    .digest('hex');
}

function prepare(cwd: string, faults: readonly Fault[]): Seed[] {
  const status = ['--literal-pathspecs', 'status', '--porcelain', '--untracked-files=all', '--'];
  for (const file of new Set(faults.map((fault) => fault.file))) {
    if (gitText([...status, file], { cwd })) throw new Error(`dirty file ${file}`);
  }
  return faults.map((fault) => {
    const { id, file } = fault;
    const path = resolve(cwd, file);
    const original = existsSync(path) ? readFileSync(path) : null;
    const content = original?.toString('utf8') ?? '';
    const edited = original && replaced(content, fault);
    if (!original || edited === null) throw new Error(`${id}: pattern not found in ${file}`);
    if (!parses(file, edited)) throw new Error(`${id}: fault does not parse in ${file}`);
    return { id, file, path, hash: hashOf(content, fault), original, edited };
  });
}

function kill(target: number): void {
  try {
    process.kill(target, 'SIGKILL');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
  }
}

function descendantsOf(root: number): number[] {
  const table = spawnSync('ps', ['-A', '-o', 'pid=,ppid='], { encoding: 'utf8' }).stdout ?? '';
  const children = new Map<number, number[]>();
  for (const line of table.split('\n')) {
    const [pid, parent] = line.trim().split(/\s+/).map(Number);
    if (pid && parent) children.set(parent, [...(children.get(parent) ?? []), pid]);
  }
  const tree = [root];
  for (const pid of tree) tree.push(...(children.get(pid) ?? []));
  return tree.slice(1);
}

function killTree(leader: number): void {
  const descendants = descendantsOf(leader);
  kill(-leader);
  for (const pid of descendants) kill(pid);
}

interface ReportedError {
  name?: string;
  message?: string;
}

function problems(errors: readonly ReportedError[] = []): RunReport['unhandled'] {
  return errors.map(({ name = 'Error', message = '' }) => ({ name, message }));
}

function moduleReport(module: TestModule): TestModuleReport {
  const suiteErrors = [...module.children.allSuites()].flatMap((suite) => suite.errors());
  return {
    file: module.relativeModuleId,
    state: module.state(),
    errors: problems([...module.errors(), ...suiteErrors]),
    tests: [...module.children.allTests()].map((test) => {
      const { state, errors } = test.result();
      return { name: test.fullName, state, errors: problems(errors) };
    }),
  };
}

export default class FaultReporter {
  onTestRunEnd(
    modules: readonly TestModule[],
    unhandled: readonly ReportedError[],
    reason: string,
  ): void {
    const path = process.env[FAULT_REPORT_ENV];
    if (!path) return;
    const report: RunReport = {
      reason,
      unhandled: problems(unhandled),
      modules: modules.map(moduleReport),
    };
    writeFileSync(path, JSON.stringify(report));
  }
}

function reportIn(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return undefined;
  }
}

function vitestRelated(cwd: string): RunTests {
  return (targets, stopped) =>
    new Promise((done, fail) => {
      const temporary = mkdtempSync(join(tmpdir(), 'seeded-faults-run-'));
      const path = join(temporary, 'report.json');
      const child = spawn('pnpm', [...VITEST_RELATED, ...targets], {
        cwd,
        detached: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, [FAULT_REPORT_ENV]: path },
      });
      const chunks: Buffer[] = [];
      const stop = (): void => {
        if (child.pid) killTree(child.pid);
        child.stdout.destroy();
        child.stderr.destroy();
      };
      stopped.addEventListener('abort', stop, { once: true });
      child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));
      child.stderr.on('data', (chunk: Buffer) => chunks.push(chunk));
      child.on('error', fail);
      child.on('close', (status, signal) => {
        stopped.removeEventListener('abort', stop);
        const report = reportIn(path);
        rmSync(temporary, { recursive: true, force: true });
        done({ status, signal, report, output: Buffer.concat(chunks).toString('utf8') });
      });
    });
}

const firstLine = (text: string): string => text.split('\n', 1)[0] ?? '';

const lastLine = (output: string): string =>
  stripVTControlCharacters(output).trim().split('\n').at(-1) ?? '';

const notMeasured = (why: string): Measurement => ({ kind: 'not-measured', why });

function unfinished({ file, state, errors, tests }: TestModuleReport): string | null {
  const [error] = errors;
  if (error) return `${OUTSIDE_A_TEST} in ${file}: ${firstLine(error.message)}`;
  const timedOut = tests.find((test) => test.errors.some(({ name }) => TIMEOUT_ERRORS.has(name)));
  if (timedOut) return `timeout in ${timedOut.name}`;
  if (!FINISHED_STATES.has(state)) return `${file} did not finish`;
  const open = tests.find((test) => !FINISHED_STATES.has(test.state));
  if (open) return `${open.name} did not finish`;
  const silent = tests.find((test) => test.state === FAILED && test.errors.length === 0);
  if (silent) return `${silent.name} failed with no error`;
  if (state === FAILED && !tests.some((test) => test.state === FAILED))
    return `${file} failed with no failed test`;
  return null;
}

function judgeReport(status: number, { reason, unhandled, modules }: RunReport): Measurement {
  if (!RUN_REASONS.has(reason)) return notMeasured(`the run ended as ${reason}`);
  const [loose] = unhandled;
  if (loose) return notMeasured(`unhandled error: ${firstLine(loose.message)}`);
  const broken = modules.map(unfinished).find((why) => why !== null);
  if (broken) return notMeasured(broken);
  const tests = modules.flatMap((module) => module.tests);
  const failed = modules.flatMap(({ file, tests: own }) =>
    own.filter((test) => test.state === FAILED).map((test) => `${file} > ${test.name}`),
  );
  if (failed.length > 0)
    return status === EXIT_TESTS_FAILED
      ? { kind: FAILED, tests: failed }
      : notMeasured(`exit ${status} with a failed test`);
  if (!tests.some((test) => test.state === PASSED)) return notMeasured('no test ran');
  return status === EXIT_OK && reason === PASSED
    ? { kind: PASSED }
    : notMeasured(`exit ${status} with no failed test`);
}

export function judge({ status, signal, output, report }: RunOutcome): Measurement {
  if (status === null || signal || status > FIRST_SIGNAL_EXIT_CODE)
    return notMeasured(`test run stopped by ${signal ?? `exit ${status}`}`);
  const parsed = runReportSchema.safeParse(report);
  if (parsed.success) return judgeReport(status, parsed.data);
  const said = lastLine(output);
  return notMeasured(`no test report (exit ${status})${said && `: ${said}`}`);
}

const unmeasured = (label: string, why: string): string =>
  `${label}: not measured, ${why}, run again`;

async function measured(
  limitMs: number,
  { scope, run, interrupted, deadline: expiry }: Session,
): Promise<Measurement> {
  const deadline = expiry(limitMs);
  const outcome = await run(scope, AbortSignal.any([interrupted, deadline]));
  if (!deadline.aborted) return judge(outcome);
  const seconds = Math.ceil(limitMs / MS_PER_SECOND);
  return notMeasured(`still running at the ${seconds} s deadline, stopped`);
}

async function runSeeded(seed: Seed, limitMs: number, session: Session): Promise<Measurement> {
  const { interrupted } = session;
  const restore = (): void => writeFileSync(seed.path, seed.original);
  interrupted.addEventListener('abort', restore, { once: true });
  try {
    writeFileSync(seed.path, seed.edited);
    return await measured(limitMs, session);
  } finally {
    interrupted.removeEventListener('abort', restore);
    restore();
  }
}

function unsteady(first: readonly string[], second: readonly string[]): string | null {
  const [one, other] = [new Set(first), new Set(second)];
  const odd = [...one.symmetricDifference(other)];
  return odd.length > 0 ? `${odd.join(', ')} failed in one run of two` : null;
}

async function confirmed(seed: Seed, limitMs: number, session: Session): Promise<Measurement> {
  const first = await runSeeded(seed, limitMs, session);
  if (first.kind !== FAILED || session.interrupted.aborted) return first;
  const second = await runSeeded(seed, limitMs, session);
  if (second.kind === 'not-measured') return second;
  const why = unsteady(first.tests, second.kind === FAILED ? second.tests : []);
  return why ? notMeasured(why) : first;
}

async function requireGreen(limitMs: number, session: Session): Promise<void> {
  const measurement = await measured(limitMs, session);
  if (session.interrupted.aborted) throw new Error('interrupted');
  if (measurement.kind === 'not-measured') throw new Error(unmeasured('baseline', measurement.why));
  if (measurement.kind === FAILED) throw new Error('tests fail without any fault');
}

async function outcomesOf(seeds: readonly Seed[], session: Session): Promise<Outcomes> {
  const { cleanRunMs, faultedFloorMs } = session.deadlines;
  const started = performance.now();
  await requireGreen(cleanRunMs, session);
  const cleanMs = performance.now() - started;
  const limitMs = Math.ceil(Math.max(faultedFloorMs, cleanMs * FAULTED_RUN_DEADLINE_PER_CLEAN_RUN));
  const outcomes: Outcomes = {};
  const unknown: string[] = [];
  for (const seed of seeds) {
    const measurement = await confirmed(seed, limitMs, session);
    if (session.interrupted.aborted) throw new Error(`interrupted, restored ${seed.file}`);
    if (measurement.kind === 'not-measured') unknown.push(unmeasured(seed.id, measurement.why));
    else {
      const verdict = measurement.kind === FAILED ? CAUGHT : MISSED;
      outcomes[seed.id] = { hash: seed.hash, verdict };
    }
  }
  if (unknown.length > 0) throw new Error(unknown.join('\n'));
  await requireGreen(limitMs, session);
  return outcomes;
}

async function interruptible(
  seeds: readonly Seed[],
  session: Omit<Session, 'interrupted'>,
): Promise<Outcomes> {
  const controller = new AbortController();
  const stop = (): void => controller.abort();
  for (const signal of STOP_SIGNALS) process.on(signal, stop);
  try {
    return await outcomesOf(seeds, { ...session, interrupted: controller.signal });
  } finally {
    for (const signal of STOP_SIGNALS) process.off(signal, stop);
  }
}

async function runList(
  [listPath, scopePath, resultPath]: [string, string, string],
  { cwd, run, log, deadlines, deadline }: Required<MainOptions>,
): Promise<number> {
  const result = resolve(cwd, resultPath);
  if (existsSync(result)) {
    readJson(cwd, resultPath, resultSchema);
    rmSync(result);
  }
  const { faults } = readJson(cwd, listPath, listSchema);
  const scope = readScope(cwd, scopePath);
  const seeds = prepare(cwd, faults);
  const tree = treeFingerprint(cwd, [result]);
  const tests = treeFingerprint(cwd, [result], isTestPath);
  const outcomes = await interruptible(seeds, { scope, run, deadlines, deadline });
  if (treeFingerprint(cwd, [result]) !== tree)
    throw new Error('the tree changed during the run, run again');
  const written = { run: randomUUID(), tree, tests, scope, faults: outcomes };
  writeFileSync(result, `${JSON.stringify(written, null, 2)}\n`);
  const ids = Object.keys(outcomes);
  const missed = ids.filter((id) => outcomes[id]?.verdict === MISSED);
  log(
    `ran: ${ids.length} faults, ${ids.length - missed.length} caught, ${missed.length} missed: ${missed.join(', ')}`.trimEnd(),
  );
  return EXIT_OK;
}

function sameScope(before: readonly string[], after: readonly string[]): boolean {
  const listed = (scope: readonly string[]): string => JSON.stringify([...new Set(scope)].sort());
  return listed(before) === listed(after);
}

function compareResults(
  beforePath: string,
  afterPath: string,
  { cwd, log, err }: Required<MainOptions>,
): number {
  const first = readJson(cwd, beforePath, resultSchema);
  const second = readJson(cwd, afterPath, resultSchema);
  const { faults: before } = first;
  const { faults: after } = second;
  const ids = Object.keys(before);
  if (ids.length !== Object.keys(after).length || !ids.every((id) => Object.hasOwn(after, id)))
    throw new Error('fault sets differ');
  const changed = ids.filter((id) => before[id]?.hash !== after[id]?.hash);
  if (changed.length > 0) throw new Error(`fault changed between the runs: ${changed.join(', ')}`);
  if (!sameScope(first.scope, second.scope)) throw new Error('scopes differ');
  if (first.run === second.run) throw new Error('both results come from one run');
  if (second.tree !== treeFingerprint(cwd, [afterPath]))
    throw new Error('the result after was not made on this tree, run it again');
  if (first.tree === second.tree)
    throw new Error(
      'both results were made on one tree, so the run before did not precede the change',
    );
  if (first.tests === second.tests)
    throw new Error(
      'no test file differs between the two runs, so the run before did not precede a test change',
    );
  const caught = ids.filter((id) => before[id]?.verdict === CAUGHT);
  if (caught.length === 0)
    throw new Error('the run before caught no fault, so there is nothing to hold');
  const lost = caught.filter((id) => after[id]?.verdict !== CAUGHT);
  if (lost.length > 0) {
    err(`lost: ${lost.length} fault(s) no longer caught: ${lost.join(', ')}`);
    return EXIT_LOST;
  }
  log(`held: ${caught.length} caught faults still caught`);
  return EXIT_OK;
}

export async function main(argv: readonly string[], options: MainOptions = {}): Promise<number> {
  const cwd = options.cwd ?? process.cwd();
  const io: Required<MainOptions> = {
    log: (line) => process.stdout.write(`${line}\n`),
    err: (line) => process.stderr.write(`${line}\n`),
    run: vitestRelated(cwd),
    deadline: (limitMs) => AbortSignal.timeout(limitMs),
    deadlines: {
      cleanRunMs: CLEAN_RUN_DEADLINE_MS,
      faultedFloorMs: FAULTED_RUN_DEADLINE_FLOOR_MS,
    },
    ...options,
    cwd,
  };
  const [first, second, third] = argv;
  try {
    if (argv.length === COMPARE_ARGS && first === COMPARE_COMMAND && second && third)
      return compareResults(second, third, io);
    if (argv.length === RUN_ARGS && first !== COMPARE_COMMAND && first && second && third)
      return await runList([first, second, third], io);
    io.err(USAGE);
  } catch (error) {
    io.err(`seeded-faults: ${error instanceof Error ? error.message : String(error)}`);
  }
  return EXIT_INFRA;
}

if (isMain(import.meta.url)) process.exitCode = await main(process.argv.slice(ARGV_OFFSET));
