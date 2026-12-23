import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isMain } from '../lib/is-main.ts';
import { configArgs, SCAN_PATHS, semgrepBin } from '../lib/semgrep.ts';
import {
  type Baseline,
  type BaselineEntry,
  type BaselineScanResult,
  buildBaseline,
  compareToBaseline,
  formatReport,
  normalizePath,
  parseBaseline,
  type SourceReader,
  serializeBaseline,
  toFindings,
} from '../lib/semgrep-baseline.ts';

export const BASELINE_FILE = 'tests/fixtures/semgrep/baseline.json';

const TAG = '[check-semgrep-baseline]';
const SCRATCH_PREFIX = 'semgrep-baseline-';
const JSON_OUTPUT = 'semgrep.json';
const BYTES_PER_KIB = 1024;
const BYTES_PER_MIB = BYTES_PER_KIB * BYTES_PER_KIB;
const STDOUT_MAX_BUFFER_MIB = 64;
const STDOUT_MAX_BUFFER_BYTES = STDOUT_MAX_BUFFER_MIB * BYTES_PER_MIB;
const STDERR_EXCERPT_CHARS = 400;
const SCAN_ERROR_SUMMARY_LIMIT = 3;
const ERROR_LEVEL = 'error';
const ARGUMENT_SEPARATOR = '--';
const EXIT_OK = 0;
const EXIT_NEW_FINDINGS = 1;
const EXIT_INFRA = 2;

interface ScanError {
  level?: string;
  type?: string;
  message?: string;
  path?: string;
}

export interface ScanReport {
  results?: BaselineScanResult[];
  errors?: ScanError[];
  paths?: { scanned?: string[] };
  skipped_rules?: unknown[];
}

export type ScanOutcome = { ok: true; json: ScanReport } | { ok: false; reason: string };

export interface Args {
  sarif: string | null;
  baseline: string;
  update: boolean;
  why: string | undefined;
  paths: string[];
}

export interface RunOptions {
  argv?: string[];
  scan?: (args: Args) => ScanOutcome;
  readSource?: SourceReader;
  readText?: (path: string) => string;
  writeText?: (path: string, text: string) => void;
  exit?: (code: number) => void;
  log?: (message: string) => void;
  err?: (message: string) => void;
  annotate?: boolean;
}

const VALUE_FLAGS: ReadonlyMap<string, 'sarif' | 'baseline' | 'why'> = new Map([
  ['--sarif', 'sarif'],
  ['--baseline', 'baseline'],
  ['--why', 'why'],
]);

export function parseArgs(argv: string[]): Args {
  const args: Args = {
    sarif: null,
    baseline: BASELINE_FILE,
    update: false,
    why: undefined,
    paths: [],
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] as string;
    const valueKey = VALUE_FLAGS.get(arg);
    if (valueKey !== undefined) {
      const value = argv[++i];
      if (!value?.trim()) throw new Error(`${arg} requires an argument`);
      args[valueKey] = value;
    } else if (arg === '--update') args.update = true;
    else if (arg !== ARGUMENT_SEPARATOR) args.paths.push(arg);
  }
  if (args.paths.length === 0) args.paths = [...SCAN_PATHS];
  return args;
}

export function interpretScan(
  status: number | null,
  json: string,
  stderr: string | undefined,
): ScanOutcome {
  if (status !== EXIT_OK) {
    return {
      ok: false,
      reason: `semgrep exited with ${status === null ? 'no status' : status} (stderr: ${stderr?.slice(-STDERR_EXCERPT_CHARS) ?? ''})`,
    };
  }
  let report: ScanReport;
  try {
    report = JSON.parse(json) as ScanReport;
  } catch (e) {
    return {
      ok: false,
      reason: `unparseable semgrep JSON: ${e instanceof Error ? e.message : String(e)}`,
    };
  }
  const fatal = (report.errors ?? []).filter((error) => error.level === ERROR_LEVEL);
  if (fatal.length > 0) {
    const summary = fatal
      .slice(0, SCAN_ERROR_SUMMARY_LIMIT)
      .map((error) => error.message ?? error.type ?? 'unknown')
      .join('; ');
    return { ok: false, reason: `semgrep reported ${fatal.length} fatal error(s): ${summary}` };
  }
  if ((report.paths?.scanned ?? []).length === 0) {
    return { ok: false, reason: 'semgrep scanned no files, so a clean result would mean nothing' };
  }
  return { ok: true, json: report };
}

export function runScan(args: Args): ScanOutcome {
  const dir = mkdtempSync(join(tmpdir(), SCRATCH_PREFIX));
  try {
    const jsonPath = join(dir, JSON_OUTPUT);
    const res = spawnSync(
      semgrepBin(),
      [
        'scan',
        ...configArgs(),
        '--json-output',
        jsonPath,
        ...(args.sarif === null ? [] : ['--sarif-output', args.sarif]),
        '--metrics',
        'off',
        ...args.paths,
      ],
      {
        encoding: 'utf8',
        stdio: ['ignore', 'ignore', 'pipe'],
        maxBuffer: STDOUT_MAX_BUFFER_BYTES,
      },
    );
    if (res.error) return { ok: false, reason: `semgrep failed to run: ${res.error.message}` };
    if (res.stderr) process.stderr.write(res.stderr);
    let json = '';
    try {
      json = readFileSync(jsonPath, 'utf8');
    } catch {
      json = '';
    }
    return interpretScan(res.status, json, res.stderr);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const readSourceFromDisk: SourceReader = (path, start, end) =>
  readFileSync(path).subarray(start, end).toString('utf8');

function unscannedNote(report: ScanReport): string | undefined {
  const timeouts = (report.errors ?? []).filter((error) => error.type === 'Timeout').length;
  if (timeouts === 0) return undefined;
  return `${timeouts} analysis timeout(s) in this scan, so a finding that is missing may be unscanned and not fixed; the count moves between runs`;
}

function unprovenRetirement(report: ScanReport): (entry: BaselineEntry) => boolean {
  const errors = report.errors ?? [];
  const blind =
    (report.skipped_rules ?? []).length > 0 || errors.some((error) => error.path === undefined);
  const failed = new Set(errors.map((error) => normalizePath(error.path ?? '')));
  const scanned = new Set((report.paths?.scanned ?? []).map(normalizePath));
  return (entry) => {
    const path = normalizePath(entry.path);
    return blind || failed.has(path) || (!scanned.has(path) && existsSync(path));
  };
}

function escapeAnnotation(value: string): string {
  return value.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
}

interface Update {
  args: Args;
  baseline: Baseline;
  findings: ReturnType<typeof toFindings>;
  comparison: ReturnType<typeof compareToBaseline>;
  scanReport: ScanReport;
}

type UpdateOutput = Required<Pick<RunOptions, 'writeText' | 'log' | 'err'>>;

function updateBaseline(
  { args, baseline, findings, comparison, scanReport }: Update,
  { writeText, log, err }: UpdateOutput,
): number {
  if (comparison.added.length > 0 && !args.why) {
    err(
      `${TAG} --update adds ${comparison.added.length} finding(s); pass --why "<reason it is accepted>"`,
    );
    return EXIT_INFRA;
  }
  const next = buildBaseline(baseline, findings, args.why, unprovenRetirement(scanReport));
  const unverified = next.findings.length - findings.length;
  writeText(args.baseline, serializeBaseline(next));
  log(
    `${TAG} wrote ${args.baseline}: ${findings.length} finding(s), ${comparison.added.length} added, ${comparison.removed.length - unverified} removed, ${unverified} kept unverified`,
  );
  return EXIT_OK;
}

function reportNewFindings(
  added: Update['comparison']['added'],
  report: string,
  annotate: boolean,
  err: (message: string) => void,
): void {
  err(`${TAG} NEW FINDINGS\n${report}`);
  if (!annotate) return;
  for (const finding of added) {
    err(
      `::error file=${finding.path},line=${finding.line ?? 1},title=New Semgrep finding::${escapeAnnotation(finding.rule)}`,
    );
  }
}

export function run({
  argv = process.argv.slice(2),
  scan = runScan,
  readSource = readSourceFromDisk,
  readText = (path) => readFileSync(path, 'utf8'),
  writeText = (path, text) => writeFileSync(path, text),
  exit = process.exit,
  log = console.log,
  err = console.error,
  annotate = process.env.GITHUB_ACTIONS === 'true',
}: RunOptions = {}): void {
  let code: number = EXIT_OK;
  try {
    const args = parseArgs(argv);
    if (args.sarif !== null) rmSync(args.sarif, { force: true });
    const baseline: Baseline = parseBaseline(readText(args.baseline));
    const outcome = scan(args);
    if (!outcome.ok) {
      err(`${TAG} INFRA: ${outcome.reason}`);
      exit(EXIT_INFRA);
      return;
    }
    const findings = toFindings(outcome.json.results ?? [], readSource);
    const comparison = compareToBaseline(baseline.findings, findings);
    const report = formatReport(comparison, unscannedNote(outcome.json), !annotate);

    if (args.update) {
      const update = { args, baseline, findings, comparison, scanReport: outcome.json };
      exit(updateBaseline(update, { writeText, log, err }));
      return;
    }

    if (comparison.added.length > 0) {
      reportNewFindings(comparison.added, report, annotate, err);
      code = EXIT_NEW_FINDINGS;
    } else {
      if (report !== '') log(`${TAG}\n${report}`);
      log(
        `${TAG} OK: ${findings.length} finding(s), all in the baseline (${comparison.matched} matched, ${comparison.removed.length} fixed)`,
      );
    }
  } catch (e) {
    err(`${TAG} INFRA: ${e instanceof Error ? e.message : String(e)}`);
    code = EXIT_INFRA;
  }
  exit(code);
}

if (isMain(import.meta.url)) run();
