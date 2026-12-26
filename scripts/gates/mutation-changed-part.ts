import {
  appendFileSync,
  copyFileSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isMain } from '../lib/is-main.ts';
import {
  EXIT_INFRA,
  EXIT_OK,
  HTML_REPORT_FILE,
  type LineRange,
  measureFiles,
  printOutput,
  REPORT_FILE,
  summaryWriter,
} from './check-mutation-changed.ts';
import { loadTimeTests } from './mutation-changed-load-time.ts';
import { sourceRecord } from './mutation-changed-split.ts';

interface PartOptions {
  log?: (message: string) => void;
  err?: (message: string) => void;
  summaryPath?: string | undefined;
  env?: NodeJS.ProcessEnv;
}

const PART_INDEX = /^\d+$/;
const LINE_RANGE = /^([1-9]\d*)-([1-9]\d*)$/;

function requestedRange(text: string, lines: number): LineRange | null {
  if (text === '') return { start: 1, end: lines };
  const [, start, end] = LINE_RANGE.exec(text)?.map(Number) ?? [];
  if (start === undefined || end === undefined || start > end || end > lines) return null;
  return { start, end };
}

export function partFiles(directory: string, part: number | string) {
  return {
    receipt: join(directory, `part-${part}.json`),
    report: join(directory, `part-${part}.${REPORT_FILE}`),
    html: join(directory, `part-${part}.${HTML_REPORT_FILE}`),
  };
}

export async function main({
  log = console.log,
  err = console.error,
  summaryPath = process.env.GITHUB_STEP_SUMMARY,
  env = process.env,
}: PartOptions = {}): Promise<number> {
  const { CHANGED_FILE: file, CHANGED_PART: part = '', GITHUB_OUTPUT: outputPath } = env;
  const lines = env.CHANGED_LINES ?? '';
  if (!file || !PART_INDEX.test(part)) {
    err('[mutation-changed-part] INFRA: CHANGED_FILE and a numeric CHANGED_PART are required');
    return EXIT_INFRA;
  }
  let content: string;
  try {
    content = readFileSync(file, 'utf8');
  } catch (error) {
    err(`[mutation-changed-part] INFRA: cannot read ${file}: ${(error as Error).message}`);
    return EXIT_INFRA;
  }
  const source = sourceRecord(content);
  const range = requestedRange(lines, source.lines);
  if (range === null) {
    err(`[mutation-changed-part] INFRA: CHANGED_LINES ${lines} is not a line range of ${file}`);
    return EXIT_INFRA;
  }
  const tests = await loadTimeTests(file, content, range);
  const measured = await measureFiles(
    { files: [file], skipped: [] },
    { err, writeSummary: summaryWriter(summaryPath), range: lines ? range : undefined, tests },
  );
  if (measured === null) return EXIT_INFRA;
  const { directory, verdict, tail } = measured;
  const delivery = mkdtempSync(join(realpathSync(tmpdir()), 'stryker-changed-part-'));
  const paths = partFiles(delivery, part);
  copyFileSync(join(directory, REPORT_FILE), paths.report);
  copyFileSync(join(directory, HTML_REPORT_FILE), paths.html);
  writeFileSync(paths.receipt, JSON.stringify({ file, ...range, digest: source.digest }));
  rmSync(directory, { recursive: true, force: true });
  if (outputPath) appendFileSync(outputPath, `report-directory=${delivery}\n`);
  log(
    `[mutation-changed-part] delivered ${file} (${verdict.reason}). The final job gives the verdict.`,
  );
  if (!verdict.ok) printOutput(tail, log);
  return EXIT_OK;
}

if (isMain(import.meta.url)) process.exit(await main());
