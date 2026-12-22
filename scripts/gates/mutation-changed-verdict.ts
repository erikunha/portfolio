import {
  appendFileSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { z } from 'zod';
import strykerConfig from '@/stryker.config.mjs';
import { isMain } from '../lib/is-main.ts';
import {
  assessChanged,
  type ChangedAssessment,
  type ChangedReport,
  EXIT_INFRA,
  EXIT_OK,
  MAX_FILES,
  mutationReportSchema,
  nativeFileKey,
  nativeFileMap,
  REPORT_FILE,
  readReportJson,
  reportVerdict,
  type Selection,
  summaryMarkdown,
  summaryWriter,
  UnverifiedRunError,
} from './check-mutation-changed.ts';
import { main as mergeShardReports } from './check-mutation-weekly.ts';
import { partFiles } from './mutation-changed-part.ts';

interface VerdictOptions {
  log?: (message: string) => void;
  err?: (message: string) => void;
  summaryPath?: string | undefined;
  env?: Record<string, string | undefined>;
}

const SUCCEEDED = 'success';
const SKIPPED = 'skipped';
const NO_RESULT = 'with no recorded result';
const PARTS_FLAG = '--parts';
const ARGV_OFFSET = 2;
const USAGE = `usage: mutation-changed-verdict.ts ${PARTS_FLAG} <directory>`;
const NOTHING_TO_MUTATE =
  'No changed file is covered by the Stryker mutate globs: nothing to mutate.';

const selectionSchema = z.object({
  files: z.array(z.string().min(1)).max(MAX_FILES),
  skipped: z.array(z.string()),
});
const receiptSchema = z.object({ file: z.string() });

function readSelection(text: string | undefined): Selection {
  try {
    return selectionSchema.parse(JSON.parse(text ?? ''));
  } catch {
    throw new UnverifiedRunError('the plan job gave no usable selection of changed files');
  }
}

function partProblem(parts: string, part: number, file: string): string | null {
  const paths = partFiles(parts, part);
  const delivered = Object.values(paths).every((path) => {
    const entry = lstatSync(path, { throwIfNoEntry: false });
    return entry?.isFile() === true && entry.size > 0;
  });
  if (!delivered) return 'delivered no verified report';
  try {
    const { data: receipt } = readReportJson(parts, basename(paths.receipt), receiptSchema);
    if (receipt.file !== file) return `delivered the report of ${receipt.file}`;
    const { data: report } = readReportJson(parts, basename(paths.report), mutationReportSchema);
    return Object.keys(report.files).some((key) => key !== nativeFileKey(file))
      ? 'its report holds another file'
      : null;
  } catch (error) {
    return (error as Error).message;
  }
}

function requireDelivery(
  parts: string,
  files: readonly string[],
  result: string | undefined,
): void {
  const undelivered = files.flatMap((file, part) => {
    const problem = partProblem(parts, part, file);
    return problem === null ? [] : [`part ${part} (${file}): ${problem}`];
  });
  if (result === SUCCEEDED && undelivered.length === 0) return;
  const named =
    undelivered.length > 0
      ? undelivered.join('; ')
      : 'every report arrived, so the part jobs name the failure';
  throw new UnverifiedRunError(`the mutation parts ended ${result || NO_RESULT}. ${named}`);
}

function mergePartReports(reports: string[], out: string): ChangedReport {
  const refusals: string[] = [];
  mergeShardReports(
    ['--job-result', SUCCEEDED, '--expect', String(reports.length), '--out', out, ...reports],
    { log: () => undefined, err: (message) => refusals.push(message) },
  );
  if (!existsSync(out)) {
    throw new UnverifiedRunError(`the part reports could not be merged. ${refusals.join(' ')}`);
  }
  return JSON.parse(readFileSync(out, 'utf8')) as ChangedReport;
}

function judgeParts(parts: string, files: readonly string[], directory: string): ChangedAssessment {
  nativeFileMap(files);
  const reports = files.map((_, part) => partFiles(parts, part).report);
  const merged = mergePartReports(reports, join(directory, REPORT_FILE));
  const verdict = assessChanged(merged, strykerConfig.thresholds.break);
  if (!verdict.verified) throw new UnverifiedRunError(verdict.reason);
  for (const part of files.keys()) {
    copyFileSync(partFiles(parts, part).html, partFiles(directory, part).html);
  }
  return verdict;
}

export function main(
  argv: string[],
  {
    log = console.log,
    err = console.error,
    summaryPath = process.env.GITHUB_STEP_SUMMARY,
    env = process.env,
  }: VerdictOptions = {},
): number {
  const writeSummary = summaryWriter(summaryPath);
  let selection: Selection = { files: [], skipped: [] };
  let directory: string | undefined;
  try {
    const { PLAN_RESULT: planned, PART_RESULT: measured, GITHUB_OUTPUT: outputPath } = env;
    if (planned !== SUCCEEDED) {
      throw new UnverifiedRunError(`the plan job ended ${planned || NO_RESULT}`);
    }
    selection = readSelection(env.SELECTION);
    if (selection.files.length === 0) {
      if (measured !== SKIPPED) {
        throw new UnverifiedRunError(
          `nothing was selected, yet the mutation parts ended ${measured || NO_RESULT}`,
        );
      }
      log(`[check-mutation-changed] OK: ${NOTHING_TO_MUTATE}`);
      writeSummary(summaryMarkdown(selection, null, NOTHING_TO_MUTATE));
      return EXIT_OK;
    }
    const [flag, parts] = argv;
    if (flag !== PARTS_FLAG || !parts) throw new UnverifiedRunError(USAGE);
    requireDelivery(parts, selection.files, measured);
    directory = mkdtempSync(join(realpathSync(tmpdir()), 'stryker-changed-verdict-'));
    const verdict = judgeParts(parts, selection.files, directory);
    if (outputPath) appendFileSync(outputPath, `report-directory=${directory}\n`);
    log(`[check-mutation-changed] reports: ${directory}`);
    writeSummary(summaryMarkdown(selection, verdict, verdict.reason));
    return reportVerdict(verdict, { log, err });
  } catch (error) {
    if (directory) rmSync(directory, { recursive: true, force: true });
    const note = `Mutation run could not be verified: ${(error as Error).message}`;
    writeSummary(summaryMarkdown(selection, null, note));
    err(`[check-mutation-changed] INFRA: ${note}`);
    return EXIT_INFRA;
  }
}

if (isMain(import.meta.url)) process.exit(main(process.argv.slice(ARGV_OFFSET)));
