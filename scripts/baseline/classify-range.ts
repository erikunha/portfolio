#!/usr/bin/env tsx
import { parseArgs } from 'node:util';
import { gitText, showAtRef } from '../lib/git';
import { isMain } from '../lib/is-main';
import {
  type ChangedFile,
  type Classification,
  type CommitKind,
  classifyCommit,
  DEFAULT_MIN_SIMILARITY,
  type FileContent,
  parseNameStatus,
} from './classify';

export interface CommitEntry {
  sha: string;
  subject: string;
  result: Classification;
}

const LINE_BREAK = '\n';
const FIELD_SEPARATOR = '\t';
const SHORT_SHA_LENGTH = 7;
const KIND_COLUMN_WIDTH = 9;
const REASON_INDENT = '    ';
const COLUMN_GAP = '  ';
const RENAME_DETECTION_FLOOR = '50%';
const QUOTE_PATH_OFF = ['-c', 'core.quotepath=off'];
const ZERO_CONTEXT = '-U0';
const KINDS: readonly CommitKind[] = ['empty', 'move-only', 'mixed', 'change'];
const MATCHED_EXIT = 0;
const MISMATCH_EXIT = 1;
const USAGE_EXIT = 2;

function withPatches(root: string, sha: string, files: ChangedFile[]): ChangedFile[] {
  return files.map((file) => {
    const content = (): FileContent => ({
      ...optionalText('before', showAtRef(`${sha}^`, file.oldPath ?? file.path, { cwd: root })),
      ...optionalText('after', showAtRef(sha, file.path, { cwd: root })),
    });
    if (file.status !== 'M') return { ...file, content };
    const patch = gitText(
      [...QUOTE_PATH_OFF, 'show', '--format=', ZERO_CONTEXT, sha, '--', file.path],
      {
        cwd: root,
        trim: false,
      },
    );
    return { ...file, patch, content };
  });
}

function optionalText(key: keyof FileContent, text: string | null): FileContent {
  return text === null ? {} : { [key]: text };
}

export function classifyRange(root: string, range: string, minSimilarity?: number): CommitEntry[] {
  const log = gitText(['log', '--reverse', '--no-merges', '--format=%H%x09%s', range], {
    cwd: root,
  });
  return log
    .split(LINE_BREAK)
    .filter((line) => line !== '')
    .map((line) => {
      const [sha = '', subject = ''] = line.split(FIELD_SEPARATOR);
      const listed = gitText(
        [
          ...QUOTE_PATH_OFF,
          'diff-tree',
          '--root',
          '--no-commit-id',
          '-r',
          `-M${RENAME_DETECTION_FLOOR}`,
          '--name-status',
          sha,
        ],
        { cwd: root },
      );
      const files = withPatches(root, sha, parseNameStatus(listed));
      const options = minSimilarity === undefined ? {} : { minSimilarity };
      return { sha, subject, result: classifyCommit(files, options) };
    });
}

export function renderClassifications(entries: readonly CommitEntry[]): string {
  const lines = entries.flatMap(({ sha, subject, result }) => [
    `${sha.slice(0, SHORT_SHA_LENGTH)}${COLUMN_GAP}${result.kind.padEnd(KIND_COLUMN_WIDTH)}${COLUMN_GAP}${subject}`,
    ...result.reasons.map((reason) => `${REASON_INDENT}${reason}`),
  ]);
  return lines.length === 0 ? '' : `${lines.join(LINE_BREAK)}${LINE_BREAK}`;
}

export function exitCodeFor(
  entries: readonly CommitEntry[],
  required: CommitKind | undefined,
): number {
  if (required === undefined) return MATCHED_EXIT;
  if (entries.length === 0) return MISMATCH_EXIT;
  return entries.every((entry) => entry.result.kind === required) ? MATCHED_EXIT : MISMATCH_EXIT;
}

function main(): number {
  const { values } = parseArgs({
    options: {
      base: { type: 'string', default: 'origin/main' },
      head: { type: 'string', default: 'HEAD' },
      'min-similarity': { type: 'string', default: String(DEFAULT_MIN_SIMILARITY) },
      expect: { type: 'string' },
    },
  });
  const required = values.expect as CommitKind | undefined;
  if (required !== undefined && !KINDS.includes(required)) {
    process.stderr.write(`--expect must be one of ${KINDS.join(', ')}\n`);
    return USAGE_EXIT;
  }
  const entries = classifyRange(
    process.cwd(),
    `${values.base}..${values.head}`,
    Number(values['min-similarity']),
  );
  process.stdout.write(renderClassifications(entries));
  return exitCodeFor(entries, required);
}

if (isMain(import.meta.url)) {
  process.exitCode = main();
}
