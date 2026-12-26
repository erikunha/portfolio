import { spawn } from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  unlinkSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, posix, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { gitText } from '../lib/git.ts';
import { isMain } from '../lib/is-main.ts';
import {
  EXIT_INFRA,
  EXIT_OK,
  mutationReportSchema,
  nativeFileKey,
  SOURCE_LINE_BREAK,
} from './check-mutation-changed.ts';

export type MutationReport = z.infer<typeof mutationReportSchema>;

type IncomparableReason =
  | 'no-mutants'
  | 'source-differs'
  | 'mutant-set-differs'
  | 'file-outside-scope'
  | 'unmeasured-file'
  | 'nothing-detected';

export type Comparison =
  | { kind: 'held'; detected: number; mutants: number }
  | { kind: 'lost'; mutants: readonly string[] }
  | { kind: 'incomparable'; reason: IncomparableReason; detail: string };

interface MutantGroup {
  file: string;
  line: number;
  column: number;
  mutatorName: string;
  replacement: string;
  statuses: string[];
}

type Groups = ReadonlyMap<string, MutantGroup>;
type Runs = readonly (readonly ['before' | 'after', MutationReport])[];

export interface MutantRun {
  dir: string;
  files: readonly string[];
  report: string;
  interrupted: AbortSignal;
}

export type RunMutants = (request: MutantRun) => Promise<void>;

interface MainOptions {
  cwd?: string;
  run?: RunMutants;
  log?: (line: string) => void;
  err?: (line: string) => void;
}

const DETECTED: ReadonlySet<string> = new Set(['Killed', 'Timeout']);
const MEASURED: ReadonlySet<string> = new Set([...DETECTED, 'Survived', 'NoCoverage']);
const EXIT_LOST = 1;
const ARGV_OFFSET = 2;
const SCOPE_COMMAND = 'scope';
const SCOPE_ARGS = 2;
const COMPARE_ARGS = 2;
const MODULES_DIRECTORY = 'node_modules';
const SANDBOX = `.stryker-tmp/compare-${process.pid}`;
const STOP_SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;
const STRYKER_CONFIG = fileURLToPath(new URL('../../stryker-compare.config.mjs', import.meta.url));
const STRYKER_BIN = fileURLToPath(
  new URL('bin/stryker.js', import.meta.resolve('@stryker-mutator/core/package.json')),
);
const SUMMARY_TOTAL_KEY = 'total';
const REPLACEMENT_PREVIEW_CHARS = 80;
const USAGE =
  'usage: compare-mutants scope <coverage-summary.json> | compare-mutants <base-ref> <scope.txt>';

const coverageSummarySchema = z.record(
  z.string(),
  z.object({ statements: z.object({ covered: z.number().int().nonnegative() }) }),
);

export function coveredFiles(coverageSummary: unknown, root: string): readonly string[] {
  const files = Object.entries(coverageSummarySchema.parse(coverageSummary))
    .filter(([file, { statements }]) => file !== SUMMARY_TOTAL_KEY && statements.covered > 0)
    .map(([file]) => nativeFileKey(relative(root, file)));
  return [...new Set(files)].sort();
}

function incomparable(reason: IncomparableReason, detail: string): Comparison {
  return { kind: 'incomparable', reason, detail };
}

function groupMutants(report: MutationReport): Groups {
  const groups = new Map<string, MutantGroup>();
  for (const [file, { mutants }] of Object.entries(report.files)) {
    for (const { mutatorName, location, replacement = '', status } of mutants) {
      const { start, end } = location;
      const position = [start.line, start.column, end.line, end.column];
      const key = JSON.stringify([file, mutatorName, position, replacement]);
      const found = groups.get(key);
      if (found) found.statuses.push(status);
      else
        groups.set(key, {
          file,
          line: start.line,
          column: start.column,
          mutatorName,
          replacement,
          statuses: [status],
        });
    }
  }
  return groups;
}

function named({ file, line, column, mutatorName }: MutantGroup): string {
  return `${file}:${line}:${column} ${mutatorName}`;
}

function detectedIn(statuses: readonly string[] = []): string[] {
  return statuses.filter((status) => DETECTED.has(status));
}

function withoutMutants(runs: Runs): Comparison | null {
  const empty = runs.find(([, report]) =>
    Object.values(report.files).every(({ mutants }) => mutants.length === 0),
  );
  return empty ? incomparable('no-mutants', `the ${empty[0]} report has no mutant`) : null;
}

function outsideScope(runs: Runs, scope: ReadonlySet<string>): Comparison | null {
  for (const [name, report] of runs) {
    const file = Object.keys(report.files).find((candidate) => !scope.has(candidate));
    if (file !== undefined)
      return incomparable(
        'file-outside-scope',
        `${file} is in the ${name} report and not in the scope`,
      );
  }
  return null;
}

function changedSource(before: MutationReport, after: MutationReport): Comparison | null {
  const changed = Object.entries(before.files).find(([file, { source }]) => {
    const current = after.files[file];
    return current !== undefined && current.source !== source;
  });
  return changed
    ? incomparable('source-differs', `${changed[0]} changed between the two runs`)
    : null;
}

function differentSet(before: Groups, after: Groups): Comparison | null {
  let onlyBefore = 0;
  let onlyAfter = 0;
  let first: MutantGroup | undefined;
  for (const [key, group] of new Map([...after, ...before])) {
    const surplus =
      (before.get(key)?.statuses.length ?? 0) - (after.get(key)?.statuses.length ?? 0);
    if (surplus === 0) continue;
    if (surplus > 0) onlyBefore += surplus;
    else onlyAfter -= surplus;
    first ??= group;
  }
  if (!first) return null;
  return incomparable(
    'mutant-set-differs',
    `${onlyBefore} only before, ${onlyAfter} only after; first: ${named(first)}`,
  );
}

function lostMutants(before: Groups, after: Groups): string[] {
  return [...before].flatMap(([key, group]) => {
    const current = after.get(key)?.statuses ?? [];
    const was = detectedIn(group.statuses);
    const missed = current.filter((status) => !DETECTED.has(status));
    const count = Math.max(0, was.length - detectedIn(current).length);
    const preview = group.replacement
      .split(SOURCE_LINE_BREAK)
      .join(' ')
      .slice(0, REPLACEMENT_PREVIEW_CHARS);
    return was
      .slice(0, count)
      .map((status, index) => `${named(group)} ${status} -> ${missed[index]} ${preview}`.trimEnd());
  });
}

function unproven([name, report]: Runs[number], scope: readonly string[]): Comparison | null {
  const unmeasured = scope.filter(
    (file) => !report.files[file]?.mutants.some(({ status }) => MEASURED.has(status)),
  );
  if (unmeasured.length > 0)
    return incomparable(
      'unmeasured-file',
      `no mutant ran in ${unmeasured.join(', ')}: take it out of the scope and prove it with faults:run`,
    );
  const statuses = [...groupMutants(report).values()].flatMap((group) => group.statuses);
  return detectedIn(statuses).length > 0
    ? null
    : incomparable(
        'nothing-detected',
        `the ${name} run detected no mutant, so there is nothing to hold`,
      );
}

export function compareReports(
  before: MutationReport,
  after: MutationReport,
  scope: readonly string[],
): Comparison {
  const runs: Runs = [
    ['before', before],
    ['after', after],
  ];
  const unusable =
    withoutMutants(runs) ?? outsideScope(runs, new Set(scope)) ?? changedSource(before, after);
  if (unusable) return unusable;
  const old = groupMutants(before);
  const current = groupMutants(after);
  const failure = differentSet(old, current) ?? unproven(['before', before], scope);
  if (failure) return failure;
  const lost = lostMutants(old, current);
  if (lost.length > 0) return { kind: 'lost', mutants: lost };
  const statuses = [...old.values()].flatMap((group) => group.statuses);
  return { kind: 'held', detected: detectedIn(statuses).length, mutants: statuses.length };
}

function readInput(path: string): string {
  try {
    return readFileSync(path, 'utf8');
  } catch (error) {
    throw new Error(`cannot read ${path}: ${(error as NodeJS.ErrnoException).code}`);
  }
}

function parseInput<T>(path: string, label: string, schema: z.ZodType<T>): T {
  const text = readInput(path);
  try {
    return schema.parse(JSON.parse(text));
  } catch (error) {
    const issue = error instanceof z.ZodError ? error.issues[0] : undefined;
    const reason = issue
      ? `${issue.path.join('.') || '(root)'} ${issue.message}`
      : `(root) ${(error as Error).message}`;
    throw new Error(`invalid ${label} ${path}: ${reason}`);
  }
}

function listScope(summaryPath: string, { cwd, log }: Required<MainOptions>): number {
  const summary = parseInput(summaryPath, 'coverage summary', coverageSummarySchema);
  const files = coveredFiles(summary, cwd);
  if (files.length === 0) throw new Error('coverage summary lists no executed file');
  for (const file of files) log(file);
  return EXIT_OK;
}

function announce(result: Comparison, { log, err }: Required<MainOptions>): number {
  if (result.kind === 'incomparable') {
    err(`incomparable: ${result.reason}: ${result.detail}`);
    return EXIT_INFRA;
  }
  if (result.kind === 'lost') {
    err(`lost: ${result.mutants.length} mutant(s) no longer detected`);
    for (const line of result.mutants) err(`  ${line}`);
    return EXIT_LOST;
  }
  log(`held: ${result.detected} detected mutants still detected (${result.mutants} mutants)`);
  return EXIT_OK;
}

function strykerRun({ dir, files, report: path, interrupted }: MutantRun): Promise<void> {
  return new Promise((done, fail) => {
    const child = spawn(process.execPath, [STRYKER_BIN, 'run', STRYKER_CONFIG], {
      cwd: dir,
      stdio: ['ignore', 'inherit', 'inherit'],
      env: {
        ...process.env,
        STRYKER_COMPARE_FILES: JSON.stringify(files),
        STRYKER_COMPARE_REPORT: path,
        STRYKER_COMPARE_SANDBOX: SANDBOX,
      },
    });
    const stop = (): void => {
      child.kill('SIGINT');
    };
    interrupted.addEventListener('abort', stop, { once: true });
    child.on('error', fail);
    child.on('close', (status, signal) => {
      interrupted.removeEventListener('abort', stop);
      if (status === EXIT_OK) done();
      else fail(new Error(`Stryker stopped with ${signal ?? `exit ${status}`}`));
    });
  });
}

function resolveBase(ref: string, cwd: string): string {
  try {
    return gitText(['rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`], {
      cwd,
    }).trim();
  } catch (cause) {
    throw new Error(`unknown base ${ref}`, { cause });
  }
}

function readScope(path: string, cwd: string): string[] {
  const files = readInput(path)
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => posix.normalize(nativeFileKey(line)));
  if (files.length === 0) throw new Error(`empty scope ${path}`);
  const missing = files.filter((file) => !existsSync(resolve(cwd, file)));
  if (missing.length > 0) throw new Error(`scope file not found: ${missing.join(', ')}`);
  return files;
}

async function withCheckout<T>(
  commit: string,
  cwd: string,
  use: (directory: string, temporary: string) => Promise<T>,
): Promise<T> {
  const temporary = mkdtempSync(join(realpathSync(tmpdir()), 'compare-mutants-'));
  const directory = join(temporary, 'before');
  const modules = join(directory, MODULES_DIRECTORY);
  let linked = false;
  let added = false;
  try {
    gitText(['worktree', 'add', '--detach', directory, commit], { cwd });
    added = true;
    if (existsSync(join(cwd, MODULES_DIRECTORY))) {
      symlinkSync(realpathSync(join(cwd, MODULES_DIRECTORY)), modules, 'junction');
      linked = true;
    }
    return await use(directory, temporary);
  } finally {
    if (linked) unlinkSync(modules);
    if (added) gitText(['worktree', 'remove', '--force', directory], { cwd });
    rmSync(temporary, { recursive: true, force: true });
  }
}

function requireSameSources(
  files: readonly string[],
  ref: string,
  before: string,
  cwd: string,
): void {
  const changed = files.filter((file) => {
    const old = join(before, file);
    return !existsSync(old) || !readFileSync(old).equals(readFileSync(resolve(cwd, file)));
  });
  if (changed.length > 0)
    throw new Error(`${changed.join(', ')} differs from ${ref}: only tests may change`);
}

async function measure(request: MutantRun, run: RunMutants): Promise<MutationReport> {
  await run(request);
  if (request.interrupted.aborted) throw new Error('interrupted');
  return parseInput(request.report, 'report', mutationReportSchema);
}

async function interruptible<T>(work: (interrupted: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  const stop = (): void => controller.abort();
  for (const signal of STOP_SIGNALS) process.on(signal, stop);
  try {
    return await work(controller.signal);
  } finally {
    for (const signal of STOP_SIGNALS) process.off(signal, stop);
  }
}

async function compareWithBase(
  ref: string,
  scopePath: string,
  options: Required<MainOptions>,
): Promise<number> {
  const { cwd, run } = options;
  const files = readScope(resolve(cwd, scopePath), cwd);
  const commit = resolveBase(ref, cwd);
  return withCheckout(commit, cwd, (checkout, temporary) =>
    interruptible(async (interrupted) => {
      requireSameSources(files, ref, checkout, cwd);
      const shared = { files, interrupted };
      const before = await measure(
        { ...shared, dir: checkout, report: join(temporary, 'before.json') },
        run,
      );
      const runs: Runs = [['before', before]];
      const early =
        withoutMutants(runs) ??
        outsideScope(runs, new Set(files)) ??
        unproven(['before', before], files);
      if (early) return announce(early, options);
      const after = await measure(
        { ...shared, dir: cwd, report: join(temporary, 'after.json') },
        run,
      );
      return announce(compareReports(before, after, files), options);
    }),
  );
}

export async function main(argv: readonly string[], options: MainOptions = {}): Promise<number> {
  const io: Required<MainOptions> = {
    cwd: process.cwd(),
    run: strykerRun,
    log: (line) => process.stdout.write(`${line}\n`),
    err: (line) => process.stderr.write(`${line}\n`),
    ...options,
  };
  const [first, second] = argv;
  try {
    if (argv.length === SCOPE_ARGS && first === SCOPE_COMMAND && second)
      return listScope(second, io);
    if (argv.length === COMPARE_ARGS && first !== SCOPE_COMMAND && first && second)
      return await compareWithBase(first, second, io);
    io.err(USAGE);
  } catch (error) {
    io.err(`compare-mutants: ${error instanceof Error ? error.message : String(error)}`);
  }
  return EXIT_INFRA;
}

if (isMain(import.meta.url)) process.exitCode = await main(process.argv.slice(ARGV_OFFSET));
