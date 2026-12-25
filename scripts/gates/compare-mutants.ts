import { readFileSync } from 'node:fs';
import { relative } from 'node:path';
import { z } from 'zod';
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
  'no-mutants' | 'source-differs' | 'mutant-set-differs' | 'file-outside-scope';

export type Comparison =
  | { kind: 'held'; detected: number; mutants: number; filesWithoutMutants: readonly string[] }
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

interface MainOptions {
  cwd?: string;
  log?: (line: string) => void;
  err?: (line: string) => void;
}

const DETECTED: ReadonlySet<string> = new Set(['Killed', 'Timeout']);
const EXIT_LOST = 1;
const ARGV_OFFSET = 2;
const SCOPE_COMMAND = 'scope';
const SCOPE_ARGS = 2;
const COMPARE_ARGS = 3;
const SUMMARY_TOTAL_KEY = 'total';
const REPLACEMENT_PREVIEW_CHARS = 80;
const USAGE =
  'usage: compare-mutants scope <coverage-summary.json> | compare-mutants <before.json> <after.json> <scope.txt>';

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

export function compareReports(
  before: MutationReport,
  after: MutationReport,
  scope: readonly string[],
): Comparison {
  const runs: Runs = [
    ['before', before],
    ['after', after],
  ];
  const listed = new Set(scope);
  const unusable =
    withoutMutants(runs) ?? outsideScope(runs, listed) ?? changedSource(before, after);
  if (unusable) return unusable;
  const old = groupMutants(before);
  const current = groupMutants(after);
  const different = differentSet(old, current);
  if (different) return different;
  const lost = lostMutants(old, current);
  if (lost.length > 0) return { kind: 'lost', mutants: lost };
  const statuses = [...old.values()].flatMap((group) => group.statuses);
  return {
    kind: 'held',
    detected: detectedIn(statuses).length,
    mutants: statuses.length,
    filesWithoutMutants: [...listed].filter(
      (file) => !(Object.hasOwn(before.files, file) || Object.hasOwn(after.files, file)),
    ),
  };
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

function compareRuns(
  [beforePath, afterPath, scopePath]: [string, string, string],
  { log, err }: Required<MainOptions>,
): number {
  const before = parseInput(beforePath, 'report', mutationReportSchema);
  const after = parseInput(afterPath, 'report', mutationReportSchema);
  const scope = readInput(scopePath)
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  if (scope.length === 0) throw new Error(`empty scope ${scopePath}`);
  const result = compareReports(before, after, scope);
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
  for (const file of result.filesWithoutMutants) log(`no mutants in scope file: ${file}`);
  return EXIT_OK;
}

export function main(argv: readonly string[], options: MainOptions = {}): number {
  const io: Required<MainOptions> = {
    cwd: process.cwd(),
    log: (line) => process.stdout.write(`${line}\n`),
    err: (line) => process.stderr.write(`${line}\n`),
    ...options,
  };
  const [first, second, third] = argv;
  try {
    if (argv.length === SCOPE_ARGS && first === SCOPE_COMMAND && second)
      return listScope(second, io);
    if (argv.length === COMPARE_ARGS && first !== SCOPE_COMMAND && first && second && third)
      return compareRuns([first, second, third], io);
    io.err(USAGE);
  } catch (error) {
    io.err(`compare-mutants: ${error instanceof Error ? error.message : String(error)}`);
  }
  return EXIT_INFRA;
}

if (isMain(import.meta.url)) process.exitCode = main(process.argv.slice(ARGV_OFFSET));
