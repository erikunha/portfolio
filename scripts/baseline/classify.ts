import {
  isCodePath,
  isImportOnlyChange,
  type PathMove,
  revertMoves,
} from '../lib/import-normalize';

export type ChangeStatus = 'A' | 'D' | 'M' | 'R' | 'C' | 'T';

export interface ChangedFile {
  status: ChangeStatus;
  path: string;
  oldPath?: string;
  similarity?: number;
  patch?: string;
  content?: () => FileContent;
}

export interface FileContent {
  before?: string;
  after?: string;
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
const DOCUMENTATION_PATH = /\.md$/;
const EMPTY_TEXT = '';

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

function isDocumentation(path: string): boolean {
  return DOCUMENTATION_PATH.test(path);
}

function moveOf(file: ChangedFile): PathMove | undefined {
  return file.status === 'R' && file.oldPath !== undefined ? [file.oldPath, file.path] : undefined;
}

function sameModuloMoves(
  before: string,
  after: string,
  path: string,
  moves: readonly PathMove[],
): boolean {
  return isCodePath(path)
    ? isImportOnlyChange(before, after, { fileName: path, moves })
    : revertMoves(after, moves) === before;
}

function contentMatches(file: ChangedFile, moves: readonly PathMove[]): boolean {
  const { before, after } = file.content?.() ?? {};
  return (
    before !== undefined && after !== undefined && sameModuloMoves(before, after, file.path, moves)
  );
}

function pairMoves(files: readonly ChangedFile[], moves: readonly PathMove[]): PathMove[] {
  const added = files.filter((file) => file.status === 'A' && !isDocumentation(file.path));
  const taken = new Set<ChangedFile>();
  const pairs: PathMove[] = [];
  for (const gone of files.filter((file) => file.status === 'D' && !isDocumentation(file.path))) {
    const before = gone.content?.().before;
    if (before === undefined) continue;
    const match = added.find((candidate) => {
      const after = candidate.content?.().after;
      return (
        !taken.has(candidate) &&
        after !== undefined &&
        sameModuloMoves(before, after, candidate.path, moves)
      );
    });
    if (match === undefined) continue;
    taken.add(match);
    pairs.push([gone.path, match.path]);
  }
  return pairs;
}

function reasonFor(
  file: ChangedFile,
  minSimilarity: number,
  moves: readonly PathMove[],
  paired: ReadonlySet<string>,
): string | undefined {
  if (isDocumentation(file.path) || paired.has(file.path)) return undefined;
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
      return isReferenceOnlyPatch(file.patch ?? EMPTY_TEXT) || contentMatches(file, moves)
        ? undefined
        : `${file.path}: modified beyond import paths`;
    case 'R':
      return (file.similarity ?? 0) >= minSimilarity || contentMatches(file, moves)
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
  const renamedMoves = files.map(moveOf).filter((move) => move !== undefined);
  const pairs = pairMoves(files, renamedMoves);
  const moves = [...renamedMoves, ...pairs];
  const paired = new Set(pairs.flatMap((pair) => [...pair]));
  const renames =
    files.filter(
      (file) =>
        file.status === 'R' &&
        ((file.similarity ?? 0) >= minSimilarity || contentMatches(file, moves)),
    ).length + pairs.length;
  if (renames === 0) {
    return {
      kind: 'change',
      renames,
      reasons: [`no rename at or above ${minSimilarity}% similarity`],
    };
  }
  const reasons = files.flatMap((file) => reasonFor(file, minSimilarity, moves, paired) ?? []);
  return { kind: reasons.length === 0 ? 'move-only' : 'mixed', renames, reasons };
}
