import { readFileSync, writeFileSync } from 'node:fs';
import strykerConfig from '@/stryker.config.mjs';
import { isMain } from '../lib/is-main.ts';
import { assessReport, type MutationReport, scoreOf } from './check-mutation-kills.ts';

interface WeeklyArguments {
  jobResult: string | null;
  out: string | null;
  expected: number | null;
  reports: string[];
}

interface Verdict {
  code: 0 | 1 | 2;
  message: string;
}

interface MainOptions {
  log?: (message: string) => void;
  err?: (message: string) => void;
}

const SUCCESS = 'success';
const JOB_RESULT_FLAG = '--job-result';
const OUT_FLAG = '--out';
const EXPECT_FLAG = '--expect';
const EXIT_OK = 0;
const EXIT_NO_SCORE = 1;
const EXIT_AMBIGUOUS = 2;
const ARGV_OFFSET = 2;
const JSON_INDENT = 2;
const SCORE_DIGITS = 1;
const USAGE = `usage: check-mutation-weekly.ts ${JOB_RESULT_FLAG} <result> [${OUT_FLAG} <merged.json>] [${EXPECT_FLAG} <count>] <report.json>...`;

function parseArguments(argv: string[]): WeeklyArguments {
  const parsed: WeeklyArguments = { jobResult: null, out: null, expected: null, reports: [] };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index] as string;
    if (argument === JOB_RESULT_FLAG) {
      index += 1;
      parsed.jobResult = argv[index] ?? null;
    } else if (argument === EXPECT_FLAG) {
      index += 1;
      parsed.expected = Number(argv[index]);
    } else if (argument === OUT_FLAG) {
      index += 1;
      parsed.out = argv[index] ?? null;
    } else {
      parsed.reports.push(argument);
    }
  }
  return parsed;
}

function mergeReports(reports: readonly MutationReport[]): MutationReport {
  return { files: Object.assign({}, ...reports.map((report) => report.files ?? {})) };
}

function duplicatedFiles(reports: readonly MutationReport[]): string[] {
  const seen = new Set<string>();
  const duplicated = new Set<string>();
  for (const file of reports.flatMap((report) => Object.keys(report.files ?? {}))) {
    if (seen.has(file)) duplicated.add(file);
    seen.add(file);
  }
  return [...duplicated];
}

function readReport(path: string): MutationReport | string {
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as MutationReport;
  } catch (error) {
    return `cannot read report ${path}: ${(error as Error).message}`;
  }
}

function judge({ jobResult, out, expected, reports: paths }: WeeklyArguments): Verdict {
  if (jobResult !== SUCCESS) {
    return {
      code: EXIT_NO_SCORE,
      message: `the mutation job ended ${jobResult ?? 'with no recorded result'}, so this run has no score`,
    };
  }
  if (paths.length === 0) {
    return { code: EXIT_NO_SCORE, message: `no report was given. ${USAGE}` };
  }
  if (expected !== null && paths.length !== expected) {
    return {
      code: EXIT_NO_SCORE,
      message: `${expected} reports were expected and ${paths.length} arrived, so the score would miss files`,
    };
  }
  const loaded = paths.map(readReport);
  const unreadable = loaded.find((entry): entry is string => typeof entry === 'string');
  if (unreadable !== undefined) return { code: EXIT_NO_SCORE, message: unreadable };
  const reports = loaded as MutationReport[];
  const duplicated = duplicatedFiles(reports);
  if (duplicated.length > 0) {
    return {
      code: EXIT_AMBIGUOUS,
      message: `more than one report holds ${duplicated.join(', ')}, so the score would count it twice`,
    };
  }
  const merged = mergeReports(reports);
  if (out !== null) writeFileSync(out, JSON.stringify(merged, null, JSON_INDENT));
  const verdict = assessReport(merged, { breakThreshold: strykerConfig.thresholds.break });
  const score = scoreOf(merged);
  const message =
    verdict.ok && score !== null
      ? `score ${score.toFixed(SCORE_DIGITS)}% (${verdict.reason})`
      : verdict.reason;
  return { code: verdict.ok ? EXIT_OK : EXIT_NO_SCORE, message };
}

export function main(
  argv: string[],
  { log = console.log, err = console.error }: MainOptions = {},
): number {
  const verdict = judge(parseArguments(argv));
  if (verdict.code === EXIT_OK) log(`[check-mutation-weekly] OK: ${verdict.message}`);
  else err(`[check-mutation-weekly] NO SCORE: ${verdict.message}`);
  return verdict.code;
}

if (isMain(import.meta.url)) process.exit(main(process.argv.slice(ARGV_OFFSET)));
