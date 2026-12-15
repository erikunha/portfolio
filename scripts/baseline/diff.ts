export type Snapshot = Readonly<Record<string, string>>;

export interface Hunk {
  line: number;
  removed: string[];
  added: string[];
}

export interface FileChange {
  path: string;
  hunks: Hunk[];
}

export interface SnapshotDiff {
  added: string[];
  removed: string[];
  changed: FileChange[];
  ignored: string[];
}

export interface DiffOptions {
  ignore?: readonly string[];
}

export interface FormatOptions {
  maxLinesPerFile?: number;
  maxLineLength?: number;
}

const LINE_BREAK = '\n';
const PATH_SEPARATOR = '/';
const FIRST_LINE_NUMBER = 1;
const ALIGNMENT_CELL_LIMIT = 4_000_000;
const DEFAULT_MAX_LINES_PER_FILE = 40;
const DEFAULT_MAX_LINE_LENGTH = 160;
const TRUNCATION_MARK = ' ...';

function isIgnored(path: string, ignore: readonly string[]): boolean {
  return ignore.some((entry) => path === entry || path.startsWith(`${entry}${PATH_SEPARATOR}`));
}

function stripIgnored(
  snapshot: Snapshot,
  ignore: readonly string[],
  ignored: Set<string>,
): Map<string, string> {
  const kept = new Map<string, string>();
  for (const [path, content] of Object.entries(snapshot)) {
    if (isIgnored(path, ignore)) ignored.add(path);
    else kept.set(path, content);
  }
  return kept;
}

function commonPrefixLength(a: readonly string[], b: readonly string[]): number {
  const limit = Math.min(a.length, b.length);
  let index = 0;
  while (index < limit && a[index] === b[index]) index += 1;
  return index;
}

function commonSuffixLength(a: readonly string[], b: readonly string[], skip: number): number {
  const limit = Math.min(a.length, b.length) - skip;
  let length = 0;
  while (length < limit && a[a.length - 1 - length] === b[b.length - 1 - length]) length += 1;
  return length;
}

function lcsTable(a: readonly string[], b: readonly string[]): Uint32Array {
  const width = b.length + 1;
  const table = new Uint32Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      table[i * width + j] =
        a[i] === b[j]
          ? (table[(i + 1) * width + j + 1] ?? 0) + 1
          : Math.max(table[(i + 1) * width + j] ?? 0, table[i * width + j + 1] ?? 0);
    }
  }
  return table;
}

function alignedHunks(a: readonly string[], b: readonly string[], offset: number): Hunk[] {
  const width = b.length + 1;
  const table = lcsTable(a, b);
  const hunks: Hunk[] = [];
  let open: Hunk | undefined;
  const flush = (): void => {
    if (open) hunks.push(open);
    open = undefined;
  };
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      flush();
      i += 1;
      j += 1;
      continue;
    }
    open ??= { line: offset + i + FIRST_LINE_NUMBER, removed: [], added: [] };
    const dropFirst = (table[(i + 1) * width + j] ?? 0) >= (table[i * width + j + 1] ?? 0);
    if (i < a.length && (j >= b.length || dropFirst)) {
      open.removed.push(a[i] as string);
      i += 1;
    } else {
      open.added.push(b[j] as string);
      j += 1;
    }
  }
  flush();
  return hunks;
}

function lineHunks(base: string, head: string): Hunk[] {
  const a = base.split(LINE_BREAK);
  const b = head.split(LINE_BREAK);
  const prefix = commonPrefixLength(a, b);
  const suffix = commonSuffixLength(a, b, prefix);
  const middleA = a.slice(prefix, a.length - suffix);
  const middleB = b.slice(prefix, b.length - suffix);
  if (middleA.length === 0 && middleB.length === 0) return [];
  if (middleA.length * middleB.length > ALIGNMENT_CELL_LIMIT) {
    return [{ line: prefix + FIRST_LINE_NUMBER, removed: middleA, added: middleB }];
  }
  return alignedHunks(middleA, middleB, prefix);
}

export function diffSnapshots(
  base: Snapshot,
  head: Snapshot,
  options: DiffOptions = {},
): SnapshotDiff {
  const ignore = options.ignore ?? [];
  const ignored = new Set<string>();
  const baseFiles = stripIgnored(base, ignore, ignored);
  const headFiles = stripIgnored(head, ignore, ignored);
  const paths = [...new Set([...baseFiles.keys(), ...headFiles.keys()])].sort();
  const diff: SnapshotDiff = { added: [], removed: [], changed: [], ignored: [...ignored].sort() };
  for (const path of paths) {
    const before = baseFiles.get(path);
    const after = headFiles.get(path);
    if (before === undefined) diff.added.push(path);
    else if (after === undefined) diff.removed.push(path);
    else if (before !== after) diff.changed.push({ path, hunks: lineHunks(before, after) });
  }
  return diff;
}

export function isEmptyDiff(diff: SnapshotDiff): boolean {
  return diff.added.length === 0 && diff.removed.length === 0 && diff.changed.length === 0;
}

function clip(text: string, maxLength: number): string {
  return text.length <= maxLength ? text : `${text.slice(0, maxLength)}${TRUNCATION_MARK}`;
}

function formatChange(change: FileChange, maxLines: number, maxLength: number): string[] {
  const rows: string[] = [`changed: ${change.path}`];
  let budget = maxLines;
  let left = 0;
  for (const hunk of change.hunks) {
    const body = [
      ...hunk.removed.map((row) => `- ${clip(row, maxLength)}`),
      ...hunk.added.map((row) => `+ ${clip(row, maxLength)}`),
    ];
    if (budget <= 0) {
      left += body.length;
      continue;
    }
    rows.push(`@@ line ${hunk.line}`);
    const shown = body.slice(0, budget);
    rows.push(...shown);
    budget -= shown.length;
    left += body.length - shown.length;
  }
  if (left > 0) rows.push(`... ${left} more lines`);
  return rows;
}

export function formatDiff(diff: SnapshotDiff, options: FormatOptions = {}): string {
  if (isEmptyDiff(diff)) return '';
  const maxLines = options.maxLinesPerFile ?? DEFAULT_MAX_LINES_PER_FILE;
  const maxLength = options.maxLineLength ?? DEFAULT_MAX_LINE_LENGTH;
  const rows = [
    ...diff.removed.map((path) => `removed: ${path}`),
    ...diff.added.map((path) => `added: ${path}`),
    ...diff.changed.flatMap((change) => formatChange(change, maxLines, maxLength)),
  ];
  return `${rows.join(LINE_BREAK)}${LINE_BREAK}`;
}
