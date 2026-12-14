import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, rmSync } from 'node:fs';
import strykerConfig from '../../stryker.config.mjs';
import { gitText } from '../lib/git.ts';
import { isMain } from '../lib/is-main.ts';
import { assessReport, type MutationReport } from './check-mutation-kills.ts';

export interface ChangedFile {
  path: string;
  lines: number;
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
export const SURVIVOR_LIST_LIMIT = 60;

const DETECTED = new Set(['Killed', 'Timeout']);
const SCOREABLE = new Set(['Killed', 'Timeout', 'Survived', 'NoCoverage']);
const SURVIVING = new Set(['Survived', 'NoCoverage']);
const TEST_SUFFIX = /\.(?:test|spec)(\.[cm]?[jt]sx?)$/;
const PERCENT = 100;
const SCORE_DIGITS = 1;
const EXIT_OK = 0;
const EXIT_FAIL = 1;
const EXIT_INFRA = 2;
const ARGV_OFFSET = 2;
const BYTES_PER_MIB = 1024 * 1024;
const STRYKER_MAX_BUFFER_BYTES = 64 * BYTES_PER_MIB;
const STRYKER_TEMP_DIR = '.stryker-tmp';
const DEFAULT_BASE = 'origin/main';
const REGEX_SPECIAL = /[.+^${}()|[\]\\]/g;

export function globToRegExp(glob: string): RegExp {
  let source = '';
  for (let i = 0; i < glob.length; i += 1) {
    const rest = glob.slice(i);
    if (rest.startsWith('**/')) {
      source += '(?:.*/)?';
      i += 2;
    } else if (rest.startsWith('**')) {
      source += '.*';
      i += 1;
    } else if (glob[i] === '*') source += '[^/]*';
    else if (glob[i] === '?') source += '[^/]';
    else source += (glob[i] ?? '').replace(REGEX_SPECIAL, '\\$&');
  }
  return new RegExp(`^${source}$`);
}

export function inMutateSet(path: string, mutate: readonly string[]): boolean {
  let included = false;
  for (const pattern of mutate) {
    const negated = pattern.startsWith('!');
    if (globToRegExp(negated ? pattern.slice(1) : pattern).test(path)) included = !negated;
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
  for (const { path, lines } of changes) {
    const source = sourceFor(path, exists);
    if (source === null || !exists(source) || !inMutateSet(source, mutate)) continue;
    weight.set(source, (weight.get(source) ?? 0) + lines);
  }
  const ranked = [...weight.entries()].sort(([a, x], [b, y]) => y - x || a.localeCompare(b));
  const ordered = ranked.map(([path]) => path);
  return { files: ordered.slice(0, maxFiles).sort(), skipped: ordered.slice(maxFiles).sort() };
}

export function parseNumstat(text: string): ChangedFile[] {
  return text
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [added = '0', removed = '0', ...name] = line.split('\t');
      return {
        path: name.join('\t'),
        lines: (Number.parseInt(added, 10) || 0) + (Number.parseInt(removed, 10) || 0),
      };
    });
}

export function assessChanged(
  report: ChangedReport | undefined,
  breakThreshold: number | null | undefined,
): ChangedAssessment {
  const scores: FileScore[] = [];
  const survivors: SurvivingMutant[] = [];
  for (const [file, entry] of Object.entries(report?.files ?? {})) {
    const scoreable = (entry.mutants ?? []).filter((m) => SCOREABLE.has(m.status));
    if (scoreable.length === 0) continue;
    const detected = scoreable.filter((m) => DETECTED.has(m.status)).length;
    scores.push({
      file,
      score: (detected / scoreable.length) * PERCENT,
      detected,
      scoreable: scoreable.length,
    });
    for (const m of scoreable.filter((s) => SURVIVING.has(s.status))) {
      survivors.push({
        file,
        line: m.location?.start?.line ?? 0,
        mutator: m.mutatorName ?? 'unknown',
        replacement: m.replacement ?? '',
        status: m.status,
      });
    }
  }
  if (scores.length === 0) {
    return {
      ok: true,
      reason: 'the changed files hold no scoreable mutants (declarations or types only)',
      scores,
      survivors,
    };
  }
  const runner = assessReport(report as ChangedReport & MutationReport);
  if (!runner.ok) return { ok: false, reason: runner.reason, scores, survivors };
  const threshold = typeof breakThreshold === 'number' ? breakThreshold : null;
  const below = threshold === null ? [] : scores.filter((s) => s.score < threshold);
  if (below.length > 0) {
    const named = below
      .map((s) => `${s.file} ${s.score.toFixed(SCORE_DIGITS)}% (${s.detected}/${s.scoreable})`)
      .join(', ');
    return {
      ok: false,
      reason: `below the ${threshold}% break threshold: ${named}`,
      scores,
      survivors,
    };
  }
  return {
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
        `  ${s.file}:${s.line} ${s.status} ${s.mutator}${s.replacement ? ` -> ${s.replacement.replace(/\s+/g, ' ').slice(0, 80)}` : ''}`,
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

function readBase(argv: string[]): string {
  const at = argv.indexOf('--base');
  return at !== -1 && argv[at + 1] ? (argv[at + 1] as string) : DEFAULT_BASE;
}

function runStryker(files: string[]): number | null {
  rmSync(REPORT_FILE, { force: true });
  try {
    return spawnSync('pnpm', ['exec', 'stryker', 'run', '--mutate', files.join(','), '--force'], {
      stdio: 'inherit',
      maxBuffer: STRYKER_MAX_BUFFER_BYTES,
    }).status;
  } finally {
    rmSync(STRYKER_TEMP_DIR, { recursive: true, force: true });
  }
}

export function main(
  argv: string[],
  {
    log = console.log,
    err = console.error,
    summaryPath = process.env.GITHUB_STEP_SUMMARY,
  }: MainOptions = {},
): number {
  const base = readBase(argv);
  let selection: Selection;
  try {
    const changes = parseNumstat(
      gitText(['diff', '--numstat', '--no-renames', '--diff-filter=d', `${base}...HEAD`]),
    );
    selection = selectChangedSources(changes, {
      mutate: strykerConfig.mutate,
      exists: existsSync,
      maxFiles: MAX_FILES,
    });
  } catch (error) {
    err(
      `[check-mutation-changed] INFRA: cannot list the changed files: ${(error as Error).message}`,
    );
    return EXIT_INFRA;
  }
  const writeSummary = (text: string): void => {
    if (summaryPath) appendFileSync(summaryPath, text);
  };
  if (selection.files.length === 0) {
    const note = `No changed file is covered by the Stryker mutate globs (diff against ${base}): nothing to mutate.`;
    log(`[check-mutation-changed] OK: ${note}`);
    writeSummary(summaryMarkdown(selection, null, note));
    return EXIT_OK;
  }
  log(
    `[check-mutation-changed] mutating ${selection.files.length} file(s): ${selection.files.join(', ')}`,
  );
  if (selection.skipped.length > 0) {
    log(
      `[check-mutation-changed] ${selection.skipped.length} file(s) past the ${MAX_FILES}-file cap are NOT mutated here (the most-changed files are kept, the weekly run covers the rest): ${selection.skipped.join(', ')}`,
    );
  }
  const status = runStryker(selection.files);
  if (!existsSync(REPORT_FILE)) {
    err(
      `[check-mutation-changed] INFRA: Stryker wrote no ${REPORT_FILE} (exit ${status}): the runner crashed, this is not a low score.`,
    );
    return EXIT_INFRA;
  }
  let verdict: ChangedAssessment;
  try {
    verdict = assessChanged(
      JSON.parse(readFileSync(REPORT_FILE, 'utf8')) as ChangedReport,
      strykerConfig.thresholds?.break,
    );
  } catch (error) {
    err(`[check-mutation-changed] INFRA: cannot read ${REPORT_FILE}: ${(error as Error).message}`);
    return EXIT_INFRA;
  }
  writeSummary(summaryMarkdown(selection, verdict, verdict.reason));
  if (verdict.ok) {
    log(`[check-mutation-changed] OK: ${verdict.reason}`);
    return EXIT_OK;
  }
  err(`[check-mutation-changed] FAIL: ${verdict.reason}`);
  if (verdict.survivors.length > 0) {
    err(['Surviving mutants:', ...formatSurvivors(verdict.survivors)].join('\n'));
  }
  return EXIT_FAIL;
}

if (isMain(import.meta.url)) process.exit(main(process.argv.slice(ARGV_OFFSET)));
