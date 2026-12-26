import { spawnSync } from 'node:child_process';
import {
  appendFileSync,
  closeSync,
  existsSync,
  fstatSync,
  lstatSync,
  mkdtempSync,
  openSync,
  readFileSync,
  readSync,
  realpathSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripVTControlCharacters } from 'node:util';
import { minimatch } from 'minimatch';
import { z } from 'zod';
import strykerConfig from '@/stryker.config.mjs';
import { gitText, showAtRef } from '../lib/git.ts';
import { isCodePath, isImportOnlyChange, type PathMove } from '../lib/import-normalize.ts';
import { isMain } from '../lib/is-main.ts';
import { testExecutionFailure } from './check-mutation-kills.ts';

export interface ChangedFile {
  path: string;
  lines: number;
  oldPath?: string;
  importOnly?: boolean;
}

export interface Selection {
  files: string[];
  skipped: string[];
}

export interface SelectOptions {
  mutate: readonly string[];
  exists: (path: string) => boolean;
  maxFiles: number;
}

export interface LineRange {
  start: number;
  end: number;
}

export interface SurvivingMutant {
  file: string;
  line: number;
  mutator: string;
  replacement: string;
  status: string;
}

export interface FileScore {
  file: string;
  score: number;
  detected: number;
  scoreable: number;
}

export interface ChangedAssessment {
  verified: boolean;
  ok: boolean;
  reason: string;
  scores: FileScore[];
  survivors: SurvivingMutant[];
}

export interface ChangedMutant {
  status: string;
  mutatorName?: string;
  replacement?: string;
  location?: { start?: { line?: number } };
  coveredBy?: string[];
  testsCompleted?: number;
}

export interface ChangedReport {
  files?: Record<string, { mutants?: ChangedMutant[] }>;
}

export interface MainOptions {
  log?: (message: string) => void;
  err?: (message: string) => void;
  summaryPath?: string | undefined;
}

export const MAX_FILES = 6;
export const REPORT_FILE = 'mutation-report.json';
export const HTML_REPORT_FILE = 'mutation-report.html';
export const SURVIVOR_LIST_LIMIT = 60;

const DETECTED = new Set(['Killed', 'Timeout']);
const SURVIVING = new Set(['Survived', 'NoCoverage']);
const SCOREABLE = new Set([...DETECTED, ...SURVIVING]);
const RUNTIME_ERROR = 'RuntimeError';
const IGNORED = 'Ignored';
const TERMINAL = new Set([...SCOREABLE, RUNTIME_ERROR, IGNORED, 'CompileError']);
const TEST_SUFFIX = /\.(?:test|spec)(\.[cm]?[jt]sx?)$/;
const PERCENT = 100;
const REPLACEMENT_PREVIEW_CHARS = 80;
const SCORE_DIGITS = 1;
export const EXIT_OK = 0;
const EXIT_FAIL = 1;
export const EXIT_INFRA = 2;
const ARGV_OFFSET = 2;
const INDEX_NOT_FOUND = -1;
const STRYKER_CONFIG = fileURLToPath(new URL('stryker-changed.config.mjs', import.meta.url));
const PLAN_FILE = 'mutation-plan.json';
const OUTPUT_FILE = 'stryker-output.log';
const OUTPUT_TAIL_BYTES = 8192;
const OUTPUT_TAIL_LINES = 40;
const OUTPUT_LINE_BREAK = /\r\n|[\n\r]/;
const UNVERIFIED_SCORE = /\d+(?:\.\d+)?\s?%|Final mutation score|\b\d+\.\d{2}\b/g;
const WITHHELD = '[withheld]';
const TEMP_PLACEHOLDER = '<tmp>';
const REPOSITORY_PLACEHOLDER = '<repo>';
const HTML_REPORTER = new URL(
  'dist/src/reporters/html-reporter.js',
  import.meta.resolve('@stryker-mutator/core/package.json'),
);
const NATIVE_SCHEMA_VERSION = /^[12](?:\.(?:[1-9]\d*|0)){0,2}$/;
export const SOURCE_LINE_BREAK = /\r\n|[\n\r\u2028\u2029]/;
const FIRST_SOURCE_POSITION = 1;
const MIN_SCORE = 0;
const REPORT_UTF8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const SANDBOX_PREFIX = '.stryker-changed-';
const RECORD_SEPARATOR = '\0';
const FIELD_SEPARATOR = '\t';
const RENAME_EXTRA_RECORDS = 2;
const RENAME_DETECTION_FLOOR = '50%';
const HEAD_REF = 'HEAD';
const SOURCE_OF_TEST = '$1';
const DEFAULT_BASE = 'origin/main';
const BACKSLASH = '\\';
const NATIVE_PATH_SEPARATOR = '/';

export class UnverifiedRunError extends Error {}

export function nativeFileKey(file: string): string {
  return file.replaceAll(BACKSLASH, NATIVE_PATH_SEPARATOR);
}

const mutantIdentity = z.string().min(1);
const sourcePosition = z.object({
  line: z.number().int().positive(),
  column: z.number().int().positive(),
});
const mutationPlanSchema = z.object({
  files: z.array(z.string()),
  mutants: z.array(z.object({ file: z.string(), id: mutantIdentity })),
});
const reportThreshold = z.number().int().min(MIN_SCORE).max(PERCENT);
export const mutationReportSchema = z.object({
  schemaVersion: z.string().regex(NATIVE_SCHEMA_VERSION),
  thresholds: z.object({ high: reportThreshold, low: reportThreshold }),
  files: z.record(
    z.string(),
    z.object({
      language: z.string(),
      source: z.string(),
      mutants: z.array(
        z.object({
          id: mutantIdentity,
          status: z.string().refine((status) => TERMINAL.has(status)),
          mutatorName: z.string().min(1),
          replacement: z.string().optional(),
          location: z.object({ start: sourcePosition, end: sourcePosition }),
          coveredBy: z.array(z.string()).optional(),
          testsCompleted: z.number().int().nonnegative().optional(),
        }),
      ),
    }),
  ),
});

export function inMutateSet(path: string, mutate: readonly string[]): boolean {
  const file = nativeFileKey(resolve(path));
  let included = false;
  for (const pattern of mutate) {
    const negated = pattern.startsWith('!');
    const glob = nativeFileKey(resolve(negated ? pattern.slice(1) : pattern));
    if (minimatch(file, glob, { dot: false })) included = !negated;
  }
  return included;
}

export function sourceFor(path: string, exists: (path: string) => boolean): string | null {
  if (!TEST_SUFFIX.test(path)) return path;
  const sibling = path.replace(TEST_SUFFIX, '$1');
  return exists(sibling) ? sibling : null;
}

export function selectChangedSources(
  changes: readonly ChangedFile[],
  { mutate, exists, maxFiles }: SelectOptions,
): Selection {
  const weight = new Map<string, number>();
  for (const { path, lines, importOnly } of changes) {
    const source = sourceFor(path, exists);
    if (importOnly || source === null || !exists(source) || !inMutateSet(source, mutate)) continue;
    weight.set(source, (weight.get(source) ?? 0) + lines);
  }
  const ranked = [...weight.entries()].sort(([a, x], [b, y]) => y - x || a.localeCompare(b));
  const ordered = ranked.map(([path]) => path);
  return { files: ordered.slice(0, maxFiles).sort(), skipped: ordered.slice(maxFiles).sort() };
}

function countLines(added: string, removed: string): number {
  return (Number.parseInt(added, 10) || 0) + (Number.parseInt(removed, 10) || 0);
}

export function parseNumstat(text: string): ChangedFile[] {
  const nulSeparated = text.includes(RECORD_SEPARATOR);
  const records = text.split(nulSeparated ? RECORD_SEPARATOR : '\n');
  const files: ChangedFile[] = [];
  for (let index = 0; index < records.length; index += 1) {
    const record = records[index] as string;
    if (record === '') continue;
    const [added = '0', removed = '0', ...name] = record.split(FIELD_SEPARATOR);
    const lines = countLines(added, removed);
    const path = name.join(FIELD_SEPARATOR);
    if (path !== '' || !nulSeparated) {
      files.push({ path, lines });
      continue;
    }
    files.push({ path: records[index + 2] ?? '', oldPath: records[index + 1] ?? '', lines });
    index += RENAME_EXTRA_RECORDS;
  }
  return files;
}

function formatFileScore({ file, score, detected, scoreable }: FileScore): string {
  return `${file} ${score.toFixed(SCORE_DIGITS)}% (${detected}/${scoreable})`;
}

function scoreFile(
  file: string,
  mutants: readonly ChangedMutant[],
): { score: FileScore; survivors: SurvivingMutant[] } | null {
  const scoreable = mutants.filter((m) => SCOREABLE.has(m.status));
  if (scoreable.length === 0) return null;
  const detected = scoreable.filter((m) => DETECTED.has(m.status)).length;
  return {
    score: {
      file,
      score: (detected / scoreable.length) * PERCENT,
      detected,
      scoreable: scoreable.length,
    },
    survivors: scoreable
      .filter((m) => SURVIVING.has(m.status))
      .map((m) => ({
        file,
        line: m.location?.start?.line ?? 0,
        mutator: m.mutatorName ?? 'unknown',
        replacement: m.replacement ?? '',
        status: m.status,
      })),
  };
}

export function assessChanged(
  report: ChangedReport | undefined,
  breakThreshold: number | null | undefined,
): ChangedAssessment {
  const scores: FileScore[] = [];
  const survivors: SurvivingMutant[] = [];
  const entries = Object.entries(report?.files ?? {});
  const executionFailure = testExecutionFailure(
    entries.flatMap(([, entry]) => entry.mutants ?? []),
  );
  if (executionFailure) {
    return { verified: false, ok: false, reason: executionFailure, scores, survivors };
  }
  for (const [file, entry] of entries) {
    const scored = scoreFile(file, entry.mutants ?? []);
    if (scored === null) continue;
    scores.push(scored.score);
    survivors.push(...scored.survivors);
  }
  if (scores.length === 0) {
    return {
      verified: true,
      ok: true,
      reason: 'the changed files hold no scoreable mutants (declarations or types only)',
      scores,
      survivors,
    };
  }
  const threshold = typeof breakThreshold === 'number' ? breakThreshold : null;
  const below = threshold === null ? [] : scores.filter((s) => s.score < threshold);
  if (below.length > 0) {
    const named = below.map(formatFileScore).join(', ');
    return {
      verified: true,
      ok: false,
      reason: `below the ${threshold}% break threshold: ${named}`,
      scores,
      survivors,
    };
  }
  return {
    verified: true,
    ok: true,
    reason: `${scores.length} changed file(s) at or above the ${threshold ?? 'unset'}% break threshold`,
    scores,
    survivors,
  };
}

export function formatSurvivors(survivors: readonly SurvivingMutant[]): string[] {
  const lines = survivors
    .slice(0, SURVIVOR_LIST_LIMIT)
    .map(
      (s) =>
        `  ${s.file}:${s.line} ${s.status} ${s.mutator}${s.replacement ? ` -> ${s.replacement.replace(/\s+/g, ' ').slice(0, REPLACEMENT_PREVIEW_CHARS)}` : ''}`,
    );
  if (survivors.length > SURVIVOR_LIST_LIMIT) {
    lines.push(
      `  ... and ${survivors.length - SURVIVOR_LIST_LIMIT} more (see the uploaded report)`,
    );
  }
  return lines;
}

export function summaryMarkdown(
  selection: Selection,
  verdict: ChangedAssessment | null,
  note: string,
): string {
  const out = ['## Stryker mutation score of the changed files', '', note, ''];
  if (verdict) {
    out.push('| File | Score | Detected |', '| --- | --- | --- |');
    for (const s of verdict.scores) {
      out.push(`| ${s.file} | ${s.score.toFixed(SCORE_DIGITS)}% | ${s.detected}/${s.scoreable} |`);
    }
    if (verdict.survivors.length > 0) {
      out.push('', 'Surviving mutants:', '', '```', ...formatSurvivors(verdict.survivors), '```');
    }
  }
  if (selection.skipped.length > 0) {
    out.push(
      '',
      `Past the ${MAX_FILES}-file cap, not mutated here: ${selection.skipped.join(', ')}`,
    );
  }
  return `${out.join('\n')}\n`;
}

export function readBase(argv: string[]): string {
  const at = argv.indexOf('--base');
  return at !== INDEX_NOT_FOUND && argv[at + 1] ? (argv[at + 1] as string) : DEFAULT_BASE;
}

interface HtmlReporterModule {
  HtmlReporter: new (
    options: { htmlReporter: { fileName: string } },
    log: { debug: () => void; info: () => void },
  ) => {
    onMutationTestReportReady(report: unknown): void;
    wrapUp(): Promise<void>;
  };
}

async function validateHtmlReport(directory: string, report: unknown): Promise<void> {
  const referenceDirectory = mkdtempSync(
    join(realpathSync(tmpdir()), 'stryker-changed-reference-'),
  );
  try {
    const { HtmlReporter } = (await import(HTML_REPORTER.href)) as HtmlReporterModule;
    const fileName = join(referenceDirectory, HTML_REPORT_FILE);
    const reporter = new HtmlReporter(
      { htmlReporter: { fileName } },
      { debug: () => undefined, info: () => undefined },
    );
    reporter.onMutationTestReportReady(report);
    await reporter.wrapUp();
    const original = readFileSync(join(directory, HTML_REPORT_FILE));
    if (!original.equals(readFileSync(fileName))) {
      throw new UnverifiedRunError(
        `${HTML_REPORT_FILE} does not match the native rendering of ${REPORT_FILE}`,
      );
    }
  } finally {
    rmSync(referenceDirectory, { recursive: true, force: true });
  }
}

function isSourcePosition(
  lines: string[],
  { line, column }: z.infer<typeof sourcePosition>,
): boolean {
  const sourceLine = lines[line - FIRST_SOURCE_POSITION];
  return sourceLine !== undefined && column <= sourceLine.length + FIRST_SOURCE_POSITION;
}

function requireReportFiles(directory: string): void {
  for (const name of [REPORT_FILE, HTML_REPORT_FILE]) {
    const report = lstatSync(join(directory, name), { throwIfNoEntry: false });
    if (!report?.isFile() || report.size === 0) {
      throw new UnverifiedRunError(`${name} must be a nonempty regular file`);
    }
  }
}

export function readReportJson<T>(
  directory: string,
  name: string,
  schema: z.ZodType<T>,
): { data: T; raw: unknown } {
  let data: unknown;
  try {
    data = JSON.parse(REPORT_UTF8.decode(readFileSync(join(directory, name))));
  } catch {
    throw new UnverifiedRunError(`${name} could not be read as JSON`);
  }
  const parsed = schema.safeParse(data);
  if (!parsed.success) throw new UnverifiedRunError(`${name} has an invalid structure`);
  return { data: parsed.data, raw: data };
}

export function nativeFileMap(planned: readonly string[]): Map<string, string> {
  const nativeFiles = new Map<string, string>();
  for (const file of planned) {
    const key = nativeFileKey(file);
    const prior = nativeFiles.get(key);
    if (prior !== undefined && prior !== file) {
      throw new UnverifiedRunError('Distinct sources share a native report key');
    }
    nativeFiles.set(key, file);
  }
  return nativeFiles;
}

function plannedMutantIds(
  plan: z.infer<typeof mutationPlanSchema>,
  selected: readonly string[],
): Map<string, Set<string>> {
  const missing = selected.filter((file) => !plan.files.includes(file));
  if (missing.length || plan.files.length !== selected.length) {
    throw new UnverifiedRunError(
      `Stryker's instrumented inputs differ from the selection (missing: ${missing.join(', ') || 'none'})`,
    );
  }
  const remaining = new Map(selected.map((file) => [file, new Set<string>()]));
  for (const { file, id } of plan.mutants) {
    const ids = remaining.get(file);
    if (!ids || ids.has(id)) throw new UnverifiedRunError('Unexpected or duplicate planned mutant');
    ids.add(id);
  }
  return remaining;
}

export function requireExecutedMutants(
  file: string,
  mutants: readonly Pick<ChangedMutant, 'status'>[],
): void {
  if (
    mutants.some(({ status }) => status === RUNTIME_ERROR) &&
    mutants.every(({ status }) => status === RUNTIME_ERROR || status === IGNORED)
  ) {
    throw new UnverifiedRunError(`Stryker returned only runtime errors for ${file}`);
  }
}

export function withinLines(
  { location: { start, end } }: { location: { start: { line: number }; end: { line: number } } },
  range: LineRange,
): boolean {
  return start.line >= range.start && end.line <= range.end;
}

function checkResultFile(
  file: string,
  result: z.infer<typeof mutationReportSchema>['files'][string],
  ids: Set<string>,
  range: LineRange | undefined,
): void {
  const { mutants } = result;
  const lines = result.source.split(SOURCE_LINE_BREAK);
  for (const {
    id,
    location: { start, end },
  } of mutants) {
    if (!ids.delete(id)) throw new UnverifiedRunError(`Unexpected or duplicate result for ${file}`);
    if (
      !isSourcePosition(lines, start) ||
      !isSourcePosition(lines, end) ||
      start.line > end.line ||
      (start.line === end.line && start.column > end.column)
    ) {
      throw new UnverifiedRunError(`Invalid mutant range for ${file}`);
    }
  }
  if (range === undefined) requireExecutedMutants(file, mutants);
  else if (!mutants.every((mutant) => withinLines(mutant, range))) {
    throw new UnverifiedRunError(`A mutant lies outside the requested lines of ${file}`);
  }
}

async function readCompletedReport(
  directory: string,
  selected: string[],
  range: LineRange | undefined,
): Promise<ChangedReport> {
  requireReportFiles(directory);
  const { data: plan } = readReportJson(directory, PLAN_FILE, mutationPlanSchema);
  const nativeFiles = nativeFileMap(plan.files);
  const remaining = plannedMutantIds(plan, selected);
  const { data: report, raw } = readReportJson(directory, REPORT_FILE, mutationReportSchema);
  const files: [string, (typeof report.files)[string]][] = [];
  for (const [key, result] of Object.entries(report.files)) {
    const file = nativeFiles.get(key);
    const ids = file === undefined ? undefined : remaining.get(file);
    if (file === undefined || !ids) throw new UnverifiedRunError('Unexpected result file');
    checkResultFile(file, result, ids, range);
    files.push([file, result]);
  }
  for (const [file, ids] of remaining) {
    if (ids.size) throw new UnverifiedRunError(`Missing ${ids.size} planned result(s) for ${file}`);
  }
  await validateHtmlReport(directory, raw);
  return { files: Object.fromEntries(files) } as ChangedReport;
}

function outputTail(directory: string): string[] {
  const path = join(directory, OUTPUT_FILE);
  if (!existsSync(path)) return [];
  const descriptor = openSync(path, 'r');
  try {
    const { size } = fstatSync(descriptor);
    const tail = Buffer.alloc(Math.min(size, OUTPUT_TAIL_BYTES));
    readSync(descriptor, tail, 0, tail.length, size - tail.length);
    return stripVTControlCharacters(tail.toString('utf8'))
      .split(OUTPUT_LINE_BREAK)
      .filter((line) => line.trim() !== '')
      .slice(-OUTPUT_TAIL_LINES)
      .map((line) => `  | ${line}`);
  } finally {
    closeSync(descriptor);
  }
}

export function printOutput(tail: readonly string[], err: (message: string) => void): void {
  if (tail.length === 0) return;
  err(["[check-mutation-changed] last lines of Stryker's output:", ...tail].join('\n'));
}

function withholdUnverified(line: string, directory: string): string {
  return line
    .replaceAll(dirname(directory), TEMP_PLACEHOLDER)
    .replaceAll(tmpdir(), TEMP_PLACEHOLDER)
    .replaceAll(process.cwd(), REPOSITORY_PLACEHOLDER)
    .replace(UNVERIFIED_SCORE, WITHHELD);
}

async function runStryker(
  files: string[],
  directory: string,
  range: LineRange | undefined,
  tests: readonly string[],
): Promise<ChangedAssessment> {
  const output = openSync(join(directory, OUTPUT_FILE), 'w');
  const sandbox = mkdtempSync(join(process.cwd(), SANDBOX_PREFIX));
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    STRYKER_CHANGED_FILES: JSON.stringify(files),
    STRYKER_CHANGED_LINES: range ? `${range.start}-${range.end}` : '',
    STRYKER_CHANGED_RUN_DIR: directory,
    STRYKER_CHANGED_SANDBOX: sandbox,
    STRYKER_CHANGED_TESTS: tests.length ? JSON.stringify(tests) : '',
  };
  delete env.GITHUB_STEP_SUMMARY;
  delete env.GITHUB_OUTPUT;
  let child: ReturnType<typeof spawnSync>;
  try {
    child = spawnSync('pnpm', ['exec', 'stryker', 'run', STRYKER_CONFIG, '--force'], {
      stdio: ['ignore', output, output],
      env,
    });
  } finally {
    closeSync(output);
    rmSync(sandbox, { recursive: true, force: true });
  }
  const { status, signal, error } = child;
  if (error) throw new UnverifiedRunError('Stryker could not start');
  if (signal || (status !== EXIT_OK && status !== EXIT_FAIL)) {
    throw new UnverifiedRunError(`Stryker stopped with ${signal ?? `exit ${status}`}`);
  }
  const report = await readCompletedReport(directory, files, range);
  const floor = strykerConfig.thresholds.break;
  const verdict = assessChanged(report, floor);
  if (!verdict.verified) throw new UnverifiedRunError(verdict.reason);
  if (status === EXIT_FAIL) {
    const detected = verdict.scores.reduce((total, file) => total + file.detected, 0);
    const scoreable = verdict.scores.reduce((total, file) => total + file.scoreable, 0);
    if (!((detected / scoreable) * PERCENT < floor)) {
      throw new UnverifiedRunError(
        `Stryker's exit ${status} does not match its completed aggregate score`,
      );
    }
  }
  return verdict;
}

function isRelevant(path: string, mutate: readonly string[]): boolean {
  return isCodePath(path) && inMutateSet(path.replace(TEST_SUFFIX, SOURCE_OF_TEST), mutate);
}

export function listChangedFiles(
  base: string,
  cwd?: string,
  mutate: readonly string[] = strykerConfig.mutate,
): ChangedFile[] {
  const where = cwd === undefined ? {} : { cwd };
  const git = { ...where, trim: false, strictUtf8: true };
  const changes = parseNumstat(
    gitText(
      ['diff', '--numstat', '-z', `-M${RENAME_DETECTION_FLOOR}`, `${base}...${HEAD_REF}`, '--'],
      git,
    ),
  );
  const moves: PathMove[] = changes.flatMap(({ path, oldPath }) =>
    oldPath === undefined ? [] : [[oldPath, path] as const],
  );
  const mergeBase = gitText(['merge-base', base, HEAD_REF], where);
  return changes.map((change) => {
    if (!isRelevant(change.path, mutate)) return change;
    const before = showAtRef(mergeBase, change.oldPath ?? change.path, where);
    const after = showAtRef(HEAD_REF, change.path, where);
    const importOnly =
      before !== null &&
      after !== null &&
      isImportOnlyChange(before, after, { fileName: change.path, moves });
    return { ...change, importOnly };
  });
}

export function selectFromDiff(base: string): Selection {
  return selectChangedSources(listChangedFiles(base), {
    mutate: strykerConfig.mutate,
    exists: existsSync,
    maxFiles: MAX_FILES,
  });
}

export function announce(selection: Selection, log: (message: string) => void): void {
  log(
    `[check-mutation-changed] mutating ${selection.files.length} file(s): ${selection.files.join(', ')}`,
  );
  if (selection.skipped.length > 0) {
    log(
      `[check-mutation-changed] ${selection.skipped.length} file(s) past the ${MAX_FILES}-file cap are NOT mutated here (the most-changed files are kept, the weekly run covers the rest): ${selection.skipped.join(', ')}`,
    );
  }
}

export function reportVerdict(
  verdict: ChangedAssessment,
  { log, err }: Required<Pick<MainOptions, 'log' | 'err'>>,
): number {
  if (verdict.ok) {
    for (const score of verdict.scores) log(`[check-mutation-changed] ${formatFileScore(score)}`);
    log(`[check-mutation-changed] OK: ${verdict.reason}`);
    return EXIT_OK;
  }
  err(`[check-mutation-changed] FAIL: ${verdict.reason}`);
  if (verdict.survivors.length > 0) {
    err(['Surviving mutants:', ...formatSurvivors(verdict.survivors)].join('\n'));
  }
  return EXIT_FAIL;
}

export function summaryWriter(summaryPath: string | undefined): (text: string) => void {
  return (text) => {
    if (summaryPath) appendFileSync(summaryPath, text);
  };
}

export interface Measurement {
  directory: string;
  verdict: ChangedAssessment;
  tail: string[];
}

export async function measureFiles(
  selection: Selection,
  {
    err,
    writeSummary,
    range,
    tests = [],
  }: {
    err: (message: string) => void;
    writeSummary: (text: string) => void;
    range?: LineRange | undefined;
    tests?: readonly string[];
  },
): Promise<Measurement | null> {
  let directory: string | undefined;
  let verdict: ChangedAssessment;
  try {
    directory = mkdtempSync(join(realpathSync(tmpdir()), 'stryker-changed-'));
    verdict = await runStryker(selection.files, directory, range, tests);
  } catch (error) {
    let tail: string[] = [];
    if (directory) {
      const run = directory;
      tail = outputTail(run).map((line) => withholdUnverified(line, run));
      rmSync(run, { recursive: true, force: true });
    }
    const reason =
      error instanceof UnverifiedRunError ? error.message : 'Could not use the run directory';
    const note = `Mutation run could not be verified: ${reason}`;
    writeSummary(summaryMarkdown(selection, null, note));
    err(`[check-mutation-changed] INFRA: ${note}`);
    printOutput(tail, err);
    return null;
  }
  const tail = outputTail(directory);
  rmSync(join(directory, OUTPUT_FILE), { force: true });
  rmSync(join(directory, PLAN_FILE), { force: true });
  return { directory, verdict, tail };
}

export async function main(
  argv: string[],
  {
    log = console.log,
    err = console.error,
    summaryPath = process.env.GITHUB_STEP_SUMMARY,
  }: MainOptions = {},
): Promise<number> {
  const base = readBase(argv);
  let selection: Selection;
  try {
    selection = selectFromDiff(base);
  } catch (error) {
    err(
      `[check-mutation-changed] INFRA: cannot list the changed files: ${(error as Error).message}`,
    );
    return EXIT_INFRA;
  }
  const writeSummary = summaryWriter(summaryPath);
  if (selection.files.length === 0) {
    const note = `No changed file is covered by the Stryker mutate globs (diff against ${base}): nothing to mutate.`;
    log(`[check-mutation-changed] OK: ${note}`);
    writeSummary(summaryMarkdown(selection, null, note));
    return EXIT_OK;
  }
  announce(selection, log);
  const measured = await measureFiles(selection, { err, writeSummary });
  if (measured === null) return EXIT_INFRA;
  const { directory, verdict, tail } = measured;
  if (process.env.GITHUB_OUTPUT)
    appendFileSync(process.env.GITHUB_OUTPUT, `report-directory=${directory}\n`);
  log(`[check-mutation-changed] reports: ${directory}`);
  writeSummary(summaryMarkdown(selection, verdict, verdict.reason));
  const code = reportVerdict(verdict, { log, err });
  if (code !== EXIT_OK) printOutput(tail, err);
  return code;
}

if (isMain(import.meta.url)) process.exit(await main(process.argv.slice(ARGV_OFFSET)));
