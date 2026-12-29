import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { GIT_MAX_BUFFER_BYTES, gitText, isAbsentCommit } from '../lib/git';
import { ARCHIVE_DIR, ARCHIVE_FILE, anchorFor, parseArchive } from './decisions-archive';

export const REMOVED_FILE = `${ARCHIVE_DIR}/removed.md`;
export const BASE_VARIABLE = 'DECISIONS_BASE';

const DEFAULT_UPSTREAM = 'origin/main';
const NO_COMMIT = /^0+$/;
const LINE_BREAK = '\n';
const SHORT_COMMIT_LENGTH = 8;
const GIT_OK = 0;
const NOT_FOUND = -1;
const BLOB_HEADER = /^[0-9a-f]+ blob (\d+)$/;
const SECTION_HEADING = /^## (.+)$/;
const DATE_AND_SEPARATOR = /^- \*\*\d{4}-\d{2}-\d{2}(?:\*\*|[^*]*\*\*)(?:\s*[·:-]\s*|\s+)/;
const BOLD_LEAD = /^\*\*(.+?)\*\*/;
const LIST_ITEM = /^[-*+] /;
const DECLARATION = /^- `?(\d{4}-\d{2}(?:-\d{2})?-[0-9a-f]{4})`?: \S/;

interface Archive {
  month: string;
  markdown: string;
}

interface DecisionRecord {
  id: string;
  title: string;
  name: string;
  file: string;
}

function recordsOf({ month, markdown }: Archive): DecisionRecord[] {
  const file = `${ARCHIVE_DIR}/${month}.md`;
  const entries = parseArchive(markdown).map((entry) => {
    const body = entry.firstLine.replace(DATE_AND_SEPARATOR, '');
    const name = BOLD_LEAD.exec(body)?.[1] ?? body;
    const id = entry.anchor ?? entry.expectedAnchor;
    return { id, name, title: `${entry.date} ${name}`, file };
  });
  const sections = markdown.split(LINE_BREAK).flatMap((line) => {
    const name = SECTION_HEADING.exec(line)?.[1];
    if (name === undefined) return [];
    return [{ id: anchorFor(month, line), name, title: line, file }];
  });
  return [...entries, ...sections];
}

function unmatched(base: readonly DecisionRecord[], head: readonly DecisionRecord[]) {
  const left = [...head];
  const take = (matches: (record: DecisionRecord) => boolean): boolean => {
    const index = left.findIndex(matches);
    if (index >= 0) left.splice(index, 1);
    return index >= 0;
  };
  return base
    .filter((record) => !take((other) => other.id === record.id))
    .filter((record) => !take((other) => other.title === record.title));
}

type Warn = (line: string) => void;

const isShallow = (root: string): boolean =>
  gitText(['rev-parse', '--is-shallow-repository'], { cwd: root }) === 'true';

function mergeBase(root: string, requested: string | undefined): string {
  const named = requested !== undefined && requested !== '' && !NO_COMMIT.test(requested);
  const ref = named ? requested : DEFAULT_UPSTREAM;
  try {
    return gitText(['merge-base', 'HEAD', ref], { cwd: root });
  } catch (error) {
    throw new Error(
      `no merge base of HEAD and ${ref}, so no decision can be checked for loss. ` +
        `Fetch that commit (git fetch --unshallow in a shallow clone) or set ${BASE_VARIABLE} to one.`,
      { cause: error },
    );
  }
}

function baseCommits(root: string, requested: string | undefined, warn: Warn): string[] {
  const rewritten =
    requested !== undefined &&
    !NO_COMMIT.test(requested) &&
    isAbsentCommit(requested, { cwd: root }) &&
    !isShallow(root);
  if (!rewritten) return [mergeBase(root, requested)];
  warn(
    `${requested} is not a commit of this clone, so every commit that changed a decision is compared`,
  );
  return gitText(['log', '--full-history', '--format=%H', 'HEAD', '--', ARCHIVE_DIR], { cwd: root })
    .split(LINE_BREAK)
    .filter(Boolean);
}

function blobsAt(root: string, commit: string, paths: readonly string[]): string[] {
  const result = spawnSync('git', ['cat-file', '--batch'], {
    cwd: root,
    input: paths.map((path) => `${commit}:${path}${LINE_BREAK}`).join(''),
    maxBuffer: GIT_MAX_BUFFER_BYTES,
  });
  if (result.status !== GIT_OK) throw new Error(`git cat-file failed at ${commit}`);
  let offset = 0;
  return paths.map((path) => {
    const headerEnd = result.stdout.indexOf(LINE_BREAK, offset);
    const header = result.stdout.toString('utf8', offset, headerEnd);
    const size = BLOB_HEADER.exec(header)?.[1];
    if (headerEnd === NOT_FOUND || size === undefined) {
      throw new Error(`${path} cannot be read at ${commit}`);
    }
    const start = headerEnd + LINE_BREAK.length;
    offset = start + Number(size) + LINE_BREAK.length;
    return result.stdout.toString('utf8', start, start + Number(size));
  });
}

function archivesAt(root: string, commit: string): Archive[] {
  const listed = gitText(['ls-tree', '--name-only', commit, '--', `${ARCHIVE_DIR}/`], {
    cwd: root,
  });
  const found = listed.split(LINE_BREAK).flatMap((path) => {
    const month = ARCHIVE_FILE.exec(basename(path))?.[1];
    return month === undefined ? [] : [{ month, path }];
  });
  const paths = found.map(({ path }) => path);
  const contents = blobsAt(root, commit, paths);
  return found.map(({ month }, index) => ({
    month,
    markdown: contents[index] ?? '',
  }));
}

function archivesOnDisk(root: string): Archive[] {
  const dir = join(root, ARCHIVE_DIR);
  return readdirSync(dir).flatMap((name) => {
    const month = ARCHIVE_FILE.exec(name)?.[1];
    return month === undefined ? [] : [{ month, markdown: readFileSync(join(dir, name), 'utf8') }];
  });
}

function declarations(root: string): { ids: Set<string>; unread: string[] } {
  const path = join(root, REMOVED_FILE);
  const lines = existsSync(path) ? readFileSync(path, 'utf8').split(LINE_BREAK) : [];
  const ids = new Set<string>();
  const unread = lines.flatMap((line, index) => {
    const id = DECLARATION.exec(line)?.[1];
    if (id !== undefined) ids.add(id);
    if (id !== undefined || !LIST_ITEM.test(line)) return [];
    return [`${REMOVED_FILE}:${index + 1}: write this line as "- <anchor>: <why>"`];
  });
  return { ids, unread };
}

export function presenceProblems(
  root: string,
  requestedBase: string | undefined,
  warn: Warn = console.warn,
): string[] {
  const commits = baseCommits(root, requestedBase, warn);
  const head = archivesOnDisk(root).flatMap(recordsOf);
  const { ids, unread } = declarations(root);
  const lost = new Map<string, string>();
  for (const commit of commits) {
    for (const record of unmatched(archivesAt(root, commit).flatMap(recordsOf), head)) {
      if (ids.has(record.id) || lost.has(record.id)) continue;
      lost.set(
        record.id,
        `${record.file}: the decision "${record.name}" (${record.id}) is on the base ` +
          `${commit.slice(0, SHORT_COMMIT_LENGTH)} and is missing here. Restore it, or, to reword ` +
          `or replace it on purpose, add the line "- ${record.id}: <why>" to ${REMOVED_FILE}`,
      );
    }
  }
  return [...lost.values(), ...unread];
}
