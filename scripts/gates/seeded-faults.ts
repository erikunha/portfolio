import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import ts from '@typescript/typescript6';
import { z } from 'zod';
import { gitText } from '../lib/git.ts';
import { isMain } from '../lib/is-main.ts';

export interface RunOutcome {
  status: number | null;
  output: string;
  signal?: NodeJS.Signals | null;
}

type RunTests = (targets: readonly string[], interrupted: AbortSignal) => Promise<RunOutcome>;

interface MainOptions {
  cwd?: string;
  run?: RunTests;
  log?: (line: string) => void;
  err?: (line: string) => void;
}

const EXIT_OK = 0;
const EXIT_LOST = 1;
const EXIT_INFRA = 2;
const FIRST_SIGNAL_EXIT_CODE = 128;
const ARGV_OFFSET = 2;
const RUN_ARGS = 3;
const COMPARE_ARGS = 3;
const COMPARE_COMMAND = 'compare';
const TIMEOUT_OUTPUT = /(?:Test|Hook) timed out/;
const WORKER_CRASH_OUTPUT = /Worker exited unexpectedly/;
const NO_TEST_OUTPUT = /No test files found/;
const SCRIPT_FILE = /\.[cm]?[jt]sx?$/;
const JSON_FILE = /\.json$/;
const STOP_SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;
const VITEST_RELATED = [
  'exec',
  'vitest',
  'related',
  '--run',
  '--testTimeout=30000',
  '--passWithNoTests=false',
];
const CAUGHT = 'caught';
const MISSED = 'missed';
type Verdict = typeof CAUGHT | typeof MISSED;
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
  scope: z.array(z.string()).min(1),
  faults: z.record(z.string(), outcomeSchema).refine((faults) => Object.keys(faults).length > 0),
});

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

function killGroup(leader: number): void {
  try {
    process.kill(-leader, 'SIGKILL');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
  }
}

function vitestRelated(cwd: string): RunTests {
  return (targets, interrupted) =>
    new Promise((done, fail) => {
      const child = spawn('pnpm', [...VITEST_RELATED, ...targets], {
        cwd,
        detached: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      const chunks: Buffer[] = [];
      const stop = (): void => {
        if (child.pid) killGroup(child.pid);
      };
      interrupted.addEventListener('abort', stop, { once: true });
      child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));
      child.stderr.on('data', (chunk: Buffer) => chunks.push(chunk));
      child.on('error', fail);
      child.on('close', (status, signal) => {
        interrupted.removeEventListener('abort', stop);
        done({ status, signal, output: Buffer.concat(chunks).toString('utf8') });
      });
    });
}

function verdict(id: string, { status, signal, output }: RunOutcome): Verdict {
  const text = stripVTControlCharacters(output);
  if (TIMEOUT_OUTPUT.test(text)) throw new Error(`${id}: timeout, run again`);
  if (WORKER_CRASH_OUTPUT.test(text)) throw new Error(`${id}: worker crash, run again`);
  if (NO_TEST_OUTPUT.test(text)) throw new Error(`${id}: no test ran, run again`);
  if (status === null || status > FIRST_SIGNAL_EXIT_CODE)
    throw new Error(`${id}: test run stopped by ${signal ?? `exit ${status}`}, run again`);
  return status === EXIT_OK ? MISSED : CAUGHT;
}

async function runSeeded(seed: Seed, { scope, run, interrupted }: Session): Promise<RunOutcome> {
  const restore = (): void => writeFileSync(seed.path, seed.original);
  interrupted.addEventListener('abort', restore, { once: true });
  try {
    writeFileSync(seed.path, seed.edited);
    return await run(scope, interrupted);
  } finally {
    interrupted.removeEventListener('abort', restore);
    restore();
  }
}

async function outcomesOf(seeds: readonly Seed[], session: Session): Promise<Outcomes> {
  const { scope, run, interrupted } = session;
  const baseline = await run(scope, interrupted);
  if (interrupted.aborted) throw new Error('interrupted');
  if (baseline.status !== EXIT_OK) throw new Error('tests fail without any fault');
  const outcomes: Outcomes = {};
  for (const seed of seeds) {
    const outcome = await runSeeded(seed, session);
    if (interrupted.aborted) throw new Error(`interrupted, restored ${seed.file}`);
    outcomes[seed.id] = { hash: seed.hash, verdict: verdict(seed.id, outcome) };
  }
  return outcomes;
}

async function interruptible(
  seeds: readonly Seed[],
  scope: readonly string[],
  run: RunTests,
): Promise<Outcomes> {
  const controller = new AbortController();
  const stop = (): void => controller.abort();
  for (const signal of STOP_SIGNALS) process.on(signal, stop);
  try {
    return await outcomesOf(seeds, { scope, run, interrupted: controller.signal });
  } finally {
    for (const signal of STOP_SIGNALS) process.off(signal, stop);
  }
}

async function runList(
  [listPath, scopePath, resultPath]: [string, string, string],
  { cwd, run, log }: Required<MainOptions>,
): Promise<number> {
  const result = resolve(cwd, resultPath);
  if (existsSync(result)) {
    readJson(cwd, resultPath, resultSchema);
    rmSync(result);
  }
  const { faults } = readJson(cwd, listPath, listSchema);
  const scope = readScope(cwd, scopePath);
  const outcomes = await interruptible(prepare(cwd, faults), scope, run);
  writeFileSync(result, `${JSON.stringify({ scope, faults: outcomes }, null, 2)}\n`);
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
