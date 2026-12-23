import {
  appendFileSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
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
  requireExecutedMutants,
  type Selection,
  summaryMarkdown,
  summaryWriter,
  UnverifiedRunError,
  withinLines,
} from './check-mutation-changed.ts';
import { main as mergeShardReports } from './check-mutation-weekly.ts';
import { partFiles } from './mutation-changed-part.ts';
import type { Plan } from './mutation-changed-plan.ts';
import { type PlannedPart, partLabel, sourceRecord } from './mutation-changed-split.ts';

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

const lineNumber = z.number().int().positive();
const sourceSchema = z.object({ digest: z.string().min(1), lines: lineNumber });
const partSchema = z.object({
  file: z.string().min(1),
  start: lineNumber,
  end: lineNumber,
  mutants: z.number().int().nonnegative(),
});
const selectionSchema = z
  .object({
    files: z.array(z.string().min(1)).max(MAX_FILES),
    skipped: z.array(z.string()),
    sources: z.record(z.string(), sourceSchema),
    parts: z.array(partSchema),
  })
  .refine(
    ({ files, sources, parts }) =>
      files.every((file) => sources[file] !== undefined) &&
      parts.every(({ file }) => files.includes(file)),
  );
const receiptSchema = z.object({
  file: z.string(),
  start: lineNumber,
  end: lineNumber,
  digest: z.string(),
});

function readSelection(text: string | undefined): Plan {
  try {
    return selectionSchema.parse(JSON.parse(text ?? ''));
  } catch {
    throw new UnverifiedRunError('the plan job gave no usable selection of changed files');
  }
}

function requireExactCover({ files, sources, parts }: Plan): void {
  for (const file of files) {
    let next = 1;
    const inOrder = parts
      .filter((part) => part.file === file)
      .sort((a, b) => a.start - b.start)
      .every(({ start, end }) => {
        const follows = start === next && end >= start;
        next = end + 1;
        return follows;
      });
    if (!inOrder || next !== (sources[file]?.lines ?? 0) + 1) {
      throw new UnverifiedRunError(`the planned parts do not cover ${file} exactly once`);
    }
  }
}

function reportProblem(
  parts: string,
  index: number,
  planned: PlannedPart,
  digest: string,
): string | null {
  const paths = partFiles(parts, index);
  const { data: receipt } = readReportJson(parts, basename(paths.receipt), receiptSchema);
  if (receipt.file !== planned.file) return `delivered the report of ${receipt.file}`;
  if (receipt.start !== planned.start || receipt.end !== planned.end) {
    return `delivered lines ${receipt.start}-${receipt.end}`;
  }
  if (receipt.digest !== digest) return 'mutated another source text';
  const { data: report } = readReportJson(parts, basename(paths.report), mutationReportSchema);
  const key = nativeFileKey(planned.file);
  if (Object.keys(report.files).some((name) => name !== key))
    return 'its report holds another file';
  const result = report.files[key];
  if (result && sourceRecord(result.source).digest !== digest) {
    return 'its report holds another source text';
  }
  const mutants = result?.mutants ?? [];
  if (!mutants.every((mutant) => withinLines(mutant, planned))) {
    return 'its report holds a mutant outside its lines';
  }
  return mutants.length === planned.mutants
    ? null
    : `its report holds ${mutants.length} mutant(s) where the plan counted ${planned.mutants}`;
}

function partProblem(
  parts: string,
  index: number,
  planned: PlannedPart,
  digest: string,
): string | null {
  const delivered = Object.values(partFiles(parts, index)).every((path) => {
    const entry = lstatSync(path, { throwIfNoEntry: false });
    return entry?.isFile() === true && entry.size > 0;
  });
  if (!delivered) return 'delivered no verified report';
  try {
    return reportProblem(parts, index, planned, digest);
  } catch (error) {
    return (error as Error).message;
  }
}

function requireDelivery(parts: string, plan: Plan, result: string | undefined): void {
  const undelivered = plan.parts.flatMap((planned, index) => {
    const { digest = '', lines = 0 } = plan.sources[planned.file] ?? {};
    const problem = partProblem(parts, index, planned, digest);
    const label = partLabel(planned.file, planned, lines);
    return problem === null ? [] : [`part ${index} (${label}): ${problem}`];
  });
  if (result === SUCCEEDED && undelivered.length === 0) return;
  const named =
    undelivered.length > 0
      ? undelivered.join('; ')
      : 'every report arrived, so the part jobs name the failure';
  throw new UnverifiedRunError(`the mutation parts ended ${result || NO_RESULT}. ${named}`);
}

function stitchedFile(parts: string, plan: Plan, file: string): ChangedReport {
  const delivered = plan.parts
    .map((planned, index) => ({ planned, index }))
    .filter(({ planned }) => planned.file === file)
    .sort((a, b) => a.planned.start - b.planned.start)
    .flatMap(({ index }) => {
      const name = basename(partFiles(parts, index).report);
      const { data } = readReportJson(parts, name, mutationReportSchema);
      return Object.entries(data.files).map(([key, result]) => ({ index, key, result }));
    });
  const [first] = delivered;
  if (!first) return { files: {} };
  const mutants = delivered.flatMap(({ index, result }) =>
    result.mutants.map((mutant) => ({ ...mutant, id: `${index}-${mutant.id}` })),
  );
  return { files: { [first.key]: { ...first.result, mutants } } } as ChangedReport;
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

function judgeParts(parts: string, plan: Plan, directory: string): ChangedAssessment {
  nativeFileMap(plan.files);
  const stitches = mkdtempSync(join(realpathSync(tmpdir()), 'stryker-changed-files-'));
  let merged: ChangedReport;
  try {
    const reports = plan.files.map((file, index) => {
      const path = join(stitches, `${index}.json`);
      writeFileSync(path, JSON.stringify(stitchedFile(parts, plan, file)));
      return path;
    });
    merged = mergePartReports(reports, join(directory, REPORT_FILE));
  } finally {
    rmSync(stitches, { recursive: true, force: true });
  }
  for (const [file, result] of Object.entries(merged.files ?? {})) {
    requireExecutedMutants(file, result.mutants ?? []);
  }
  const verdict = assessChanged(merged, strykerConfig.thresholds.break);
  if (!verdict.verified) throw new UnverifiedRunError(verdict.reason);
  for (const index of plan.parts.keys()) {
    copyFileSync(partFiles(parts, index).html, partFiles(directory, index).html);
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
    const plan = readSelection(env.SELECTION);
    selection = plan;
    if (plan.files.length === 0) {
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
    requireExactCover(plan);
    requireDelivery(parts, plan, measured);
    directory = mkdtempSync(join(realpathSync(tmpdir()), 'stryker-changed-verdict-'));
    const verdict = judgeParts(parts, plan, directory);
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
