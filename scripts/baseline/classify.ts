export type ChangeStatus = 'A' | 'D' | 'M' | 'R' | 'C' | 'T';

export interface ChangedFile {
  status: ChangeStatus;
  path: string;
  oldPath?: string;
  similarity?: number;
  patch?: string;
}

export type CommitKind = 'empty' | 'move-only' | 'mixed' | 'change';

export interface Classification {
  kind: CommitKind;
  renames: number;
  reasons: string[];
}

export interface ClassifyOptions {
  minSimilarity?: number;
}

export const DEFAULT_MIN_SIMILARITY = 90;

const LINE_BREAK = '\n';
const FIELD_SEPARATOR = '\t';
const STATUS_LINE = /^(?:([ADMT])|([RC])(\d{1,3}))$/;
const PATH_LITERAL = /(['"`])(?:\.{1,2}\/|@\/)[^'"`\n]*\1/g;
const PATH_PLACEHOLDER = "''";
const REMOVED_PREFIX = '-';
const ADDED_PREFIX = '+';
const REMOVED_HEADER = '---';
const ADDED_HEADER = '+++';

export function parseNameStatus(text: string): ChangedFile[] {
  const files: ChangedFile[] = [];
  for (const line of text.split(LINE_BREAK)) {
    if (line.trim() === '') continue;
    const [code = '', first = '', second] = line.split(FIELD_SEPARATOR);
    const match = STATUS_LINE.exec(code);
    if (!match || first === '') throw new Error(`unrecognised name-status line: ${line}`);
    if (match[2] === undefined) {
      files.push({ status: match[1] as ChangeStatus, path: first });
      continue;
    }
    if (second === undefined) throw new Error(`unrecognised name-status line: ${line}`);
    files.push({
      status: match[2] as ChangeStatus,
      similarity: Number(match[3]),
      oldPath: first,
      path: second,
    });
  }
  return files;
}

function canonicalLine(line: string): string {
  return line.replace(PATH_LITERAL, PATH_PLACEHOLDER);
}

function changedLines(patch: string, prefix: string, header: string): string[] {
  return patch
    .split(LINE_BREAK)
    .filter((line) => line.startsWith(prefix) && !line.startsWith(header))
    .map((line) => canonicalLine(line.slice(prefix.length)));
}

export function isReferenceOnlyPatch(patch: string): boolean {
  const removed = changedLines(patch, REMOVED_PREFIX, REMOVED_HEADER).sort();
  const added = changedLines(patch, ADDED_PREFIX, ADDED_HEADER).sort();
  if (removed.length === 0 && added.length === 0) return false;
  return removed.length === added.length && removed.every((line, index) => line === added[index]);
}

function reasonFor(file: ChangedFile, minSimilarity: number): string | undefined {
  switch (file.status) {
    case 'A':
      return `${file.path}: added`;
    case 'D':
      return `${file.path}: deleted`;
    case 'C':
      return `${file.path}: copied`;
    case 'T':
      return `${file.path}: type changed`;
    case 'M':
      return isReferenceOnlyPatch(file.patch ?? '')
        ? undefined
        : `${file.path}: modified beyond import paths`;
    case 'R':
      return (file.similarity ?? 0) >= minSimilarity
        ? undefined
        : `${file.path}: renamed at ${file.similarity}% similarity, below ${minSimilarity}%`;
  }
}

export function classifyCommit(
  files: readonly ChangedFile[],
  options: ClassifyOptions = {},
): Classification {
  if (files.length === 0) return { kind: 'empty', renames: 0, reasons: [] };
  const minSimilarity = options.minSimilarity ?? DEFAULT_MIN_SIMILARITY;
  const renames = files.filter(
    (file) => file.status === 'R' && (file.similarity ?? 0) >= minSimilarity,
  ).length;
  if (renames === 0) {
    return {
      kind: 'change',
      renames,
      reasons: [`no rename at or above ${minSimilarity}% similarity`],
    };
  }
  const reasons = files.flatMap((file) => reasonFor(file, minSimilarity) ?? []);
  return { kind: reasons.length === 0 ? 'move-only' : 'mixed', renames, reasons };
}
