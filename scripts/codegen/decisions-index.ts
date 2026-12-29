#!/usr/bin/env tsx
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isMain } from '../lib/is-main';
import {
  ARCHIVE_DIR,
  ARCHIVE_FILE,
  type ArchiveEntry,
  parseArchive,
  unreadRecords,
  withAnchors,
} from './decisions-archive';
import { BASE_VARIABLE, presenceProblems } from './decisions-presence';
import { REGENERATE_COMMAND } from './regenerate';

const ROOT = process.cwd();
const INDEX_FILE = 'DECISIONS.md';
const CLOSED_MONTHS_FILE = `${ARCHIVE_DIR}/closed-months.md`;
const ADR_DIR = 'docs/adr';
const COMMAND = 'pnpm decisions:index';
const CHECK_FLAG = '--check';
const LINE_BREAK = '\n';
const FAILURE_EXIT_CODE = 1;
const MAX_TITLE_LENGTH = 30;
const ELLIPSIS = '...';
const MAX_INDEX_BYTES = 60_000;
const BYTES_PER_KIB = 1024;
const MAX_ADR_KIB = 6;
const MAX_ADR_BYTES = MAX_ADR_KIB * BYTES_PER_KIB;
const FIRST_SIZED_ADR = 9;
const MAX_LISTED_PROBLEMS = 10;
const DATE_TAIL_LENGTH = 5;
const ID_START = 11;

const ADR_FILE = /^(\d{4})-.+\.md$/;
const ADR_TITLE = /^# \d{4}\. (.+)$/m;
const ADR_STATUS = /^Status: (.+)$/m;
const ADR_LOCKS = /^Locks: (.+)$/m;
const ADR_REJECTS = /^Rejects: (.+)$/m;
const ADR_LOG = /^Log: (.+)$/m;
const LOG_LINK = /\[([^\]]+)\]\(\.\.\/decisions\/(\d{4}-\d{2})\.md#([^)]+)\)/g;
const SECTION = /^## (.+)$/gm;
const REVISIT_SECTIONS = ['Revisit triggers', 'Reversibility'];
const REQUIRED_SECTIONS = ['Context', 'Decision', 'Consequences', 'Enforced by'];
const ACCEPTED = /^Accepted/;

const BOLD_LEAD = /^\*\*(.+?)\*\*/;
const BODY_AFTER_DATE = /^- \*\*\d{4}-\d{2}-\d{2}(?:\*\*|[^*]*\*\*)(?:\s*[·:-]\s*|\s+)/;
const SENTENCE_END = /[.!?](?:\s|$)/;
const TRAILING_PERIOD = /\.$/;
const LEADING_ARTICLE = /^(?:The|A|An) /;
const MARKUP = /[`*]/g;
const WHITESPACE = /\s+/g;
const SUPERSEDED_MARKER_OPEN = /(?<![`\p{L}\p{N}])Superseded/u.source;
const PARTLY_SUPERSEDED = new RegExp(`${SUPERSEDED_MARKER_OPEN} in part`, 'u');
const SUPERSEDED = new RegExp(
  `${SUPERSEDED_MARKER_OPEN}(?: \\(| \\d{4}-| by | the same day| below|:)`,
  'u',
);

export type DecisionStatus = 'active' | 'superseded' | 'partly superseded';

export interface IndexEntry {
  date: string;
  month: string;
  anchor: string;
  title: string;
  status: DecisionStatus;
}

export interface AdrRecord {
  number: string;
  file: string;
  title: string;
  status: string;
  locks: string[];
  rejects: string[];
  log: { label: string; month: string; anchor: string }[];
  sections: string[];
  bytes: number;
}

export interface ArchiveFile {
  month: string;
  markdown: string;
}

function truncate(text: string, limit: number): string {
  if (text.length <= limit) return text;
  return `${text.slice(0, limit - ELLIPSIS.length).trimEnd()}${ELLIPSIS}`;
}

export function titleOf(text: string): string {
  const bold = BOLD_LEAD.exec(text);
  const raw = bold?.[1] ?? text.slice(0, text.search(SENTENCE_END) + 1 || text.length);
  const plain = raw.replace(MARKUP, '').replace(WHITESPACE, ' ').trim();
  const trimmed = plain.replace(TRAILING_PERIOD, '').replace(LEADING_ARTICLE, '');
  return truncate(`${trimmed.charAt(0).toUpperCase()}${trimmed.slice(1)}`, MAX_TITLE_LENGTH);
}

export function statusOf(text: string): DecisionStatus {
  if (PARTLY_SUPERSEDED.test(text)) return 'partly superseded';
  return SUPERSEDED.test(text) ? 'superseded' : 'active';
}

export function toIndexEntry(entry: ArchiveEntry): IndexEntry {
  const body = entry.text.replace(BODY_AFTER_DATE, '').split(LINE_BREAK).join(' ');
  return {
    date: entry.date,
    month: entry.month,
    anchor: entry.expectedAnchor,
    title: titleOf(body),
    status: statusOf(entry.text),
  };
}

export function parseDecisions(markdown: string): IndexEntry[] {
  return parseArchive(markdown).map(toIndexEntry);
}

function listOf(markdown: string, pattern: RegExp): string[] {
  const line = pattern.exec(markdown)?.[1];
  if (line === undefined) return [];
  return line
    .split(';')
    .map((item) => item.trim().replace(TRAILING_PERIOD, ''))
    .filter((item) => item !== '');
}

export function parseAdr(file: string, markdown: string): AdrRecord {
  const logLine = ADR_LOG.exec(markdown)?.[1] ?? '';
  return {
    number: ADR_FILE.exec(file)?.[1] ?? '',
    file,
    title: ADR_TITLE.exec(markdown)?.[1] ?? file,
    status: ADR_STATUS.exec(markdown)?.[1] ?? '',
    locks: listOf(markdown, ADR_LOCKS),
    rejects: listOf(markdown, ADR_REJECTS),
    log: [...logLine.matchAll(LOG_LINK)].map((match) => ({
      label: match[1] ?? '',
      month: match[2] ?? '',
      anchor: match[3] ?? '',
    })),
    sections: [...markdown.matchAll(SECTION)].map((match) => match[1] ?? ''),
    bytes: Buffer.byteLength(markdown),
  };
}

function archivePath(month: string): string {
  return `${ARCHIVE_DIR}/${month}.md`;
}

function adrPath(adr: AdrRecord): string {
  return `${ADR_DIR}/${adr.file}`;
}

function entriesOf(archives: readonly ArchiveFile[]): IndexEntry[] {
  return archives.flatMap((archive) => parseDecisions(archive.markdown));
}

function entryRow(entry: IndexEntry): string {
  const mark = entry.status === 'active' ? '' : `(${entry.status}) `;
  const id = entry.anchor.slice(ID_START);
  return `- ${entry.date.slice(DATE_TAIL_LENGTH)} ${id} ${mark}${entry.title}`;
}

function byDateDescending(entries: readonly IndexEntry[]): IndexEntry[] {
  return [...entries].sort((a, b) => b.date.localeCompare(a.date));
}

function newestFirst(archives: readonly ArchiveFile[]): ArchiveFile[] {
  return [...archives].sort((a, b) => b.month.localeCompare(a.month));
}

function monthSection(archive: ArchiveFile, link: string): string[] {
  const entries = byDateDescending(parseDecisions(archive.markdown));
  return [
    `### ${archive.month}: ${entries.length} entries, [archive](${link})`,
    '',
    ...entries.map(entryRow),
    '',
  ];
}

function closedMonthRow(archive: ArchiveFile): string {
  const count = parseDecisions(archive.markdown).length;
  return `- ${archive.month}: ${count} entries, [archive](${archivePath(archive.month)}), titles in [closed months](${CLOSED_MONTHS_FILE})`;
}

function monthSections(archives: readonly ArchiveFile[]): string[] {
  const [open, ...closed] = newestFirst(archives);
  if (open === undefined) return [];
  return [
    ...monthSection(open, archivePath(open.month)),
    ...(closed.length === 0 ? [] : ['### Closed months', '', ...closed.map(closedMonthRow)]),
  ];
}

export function renderClosedMonths(archives: readonly ArchiveFile[]): string {
  return [
    '# Closed months',
    '',
    `Generated by \`${COMMAND}\`; do not edit by hand. Titles of every decision before the month \`${INDEX_FILE}\` lists. A row is \`MM-DD id title\`, and its archive anchor is \`#YYYY-MM-DD-id\`.`,
    '',
    ...newestFirst(archives)
      .slice(1)
      .flatMap((archive) => monthSection(archive, `${archive.month}.md`)),
  ]
    .join(LINE_BREAK)
    .trimEnd()
    .concat(LINE_BREAK);
}

function acceptedAdrs(adrs: readonly AdrRecord[]): AdrRecord[] {
  return adrs.filter((adr) => ACCEPTED.test(adr.status));
}

function standingItems(adrs: readonly AdrRecord[], pick: (adr: AdrRecord) => string[]): string[] {
  return acceptedAdrs(adrs).flatMap((adr) => {
    const items = pick(adr);
    return items.length === 0 ? [] : [`- [${adr.number}](${adrPath(adr)}): ${items.join('; ')}`];
  });
}

function adrRow(adr: AdrRecord): string {
  return `- [${adr.number}](${adrPath(adr)}) ${adr.title}. ${adr.status}.`;
}

export function renderIndex(archives: readonly ArchiveFile[], adrs: readonly AdrRecord[]): string {
  const total = entriesOf(archives).length;
  return [
    '# DECISIONS',
    '',
    `Generated by \`${COMMAND}\`; do not edit by hand. This file is the index of the decision log: ${total} dated entries in monthly archives (\`${ARCHIVE_DIR}/YYYY-MM.md\`, wording never edited) and the numbered ADRs in \`${ADR_DIR}/\`.`,
    '',
    'Was it rejected? Scan "Locked and rejected", open the ADR it names, then the log entries the ADR links. Find a smaller decision of this month in "Entries by month" and an older one in the closed months file: a row is `MM-DD id title`, and its archive anchor is `#YYYY-MM-DD-id` in that month file.',
    '',
    'Add a decision as one bullet at the top of the month file, starting with its date and ending with a reversibility note, then run the command above. A standing decision that a gate, a stack lock or a rejection depends on is an ADR (`docs/adr/TEMPLATE.md`).',
    '',
    '## Locked and rejected',
    '',
    'Each line holds until a newer ADR supersedes its record.',
    '',
    '### Locked',
    '',
    ...standingItems(adrs, (adr) => adr.locks),
    '',
    '### Rejected',
    '',
    ...standingItems(adrs, (adr) => adr.rejects),
    '',
    '## Standing decisions (ADRs)',
    '',
    ...adrs.map(adrRow),
    '',
    '## Entries by month',
    '',
    ...monthSections(archives),
  ]
    .join(LINE_BREAK)
    .trimEnd()
    .concat(LINE_BREAK);
}

function anchorsByMonth(archives: readonly ArchiveFile[]): Map<string, ReadonlySet<string>> {
  return new Map(
    archives.map(({ month, markdown }) => [
      month,
      new Set(parseDecisions(markdown).map((entry) => entry.anchor)),
    ]),
  );
}

function adrProblems(adr: AdrRecord, anchors: ReadonlyMap<string, ReadonlySet<string>>): string[] {
  const where = adrPath(adr);
  const found: string[] = [];
  const missing = REQUIRED_SECTIONS.filter((name) => !adr.sections.includes(name));
  for (const name of missing) found.push(`${where}: no "## ${name}" section`);
  if (!REVISIT_SECTIONS.some((name) => adr.sections.includes(name))) {
    found.push(`${where}: no "## Revisit triggers" section`);
  }
  if (adr.status === '') found.push(`${where}: no "Status:" line`);
  if (Number(adr.number) >= FIRST_SIZED_ADR && adr.bytes > MAX_ADR_BYTES) {
    found.push(`${where}: ${adr.bytes} bytes, over the ${MAX_ADR_BYTES} byte record limit`);
  }
  for (const link of adr.log) {
    if (!anchors.get(link.month)?.has(link.anchor)) {
      found.push(`${where}: log link ${link.month}.md#${link.anchor} names no archive entry`);
    }
  }
  return found;
}

function archiveProblems(archive: ArchiveFile): string[] {
  const where = archivePath(archive.month);
  const entries = parseArchive(archive.markdown);
  const misplaced = entries.filter((entry) => entry.month !== archive.month);
  const stale = entries.filter((entry) => entry.anchor !== entry.expectedAnchor);
  return [
    ...unreadRecords(archive.markdown).map(
      (record) =>
        `${where}:${record.line}: not read as a record: ${record.text}; write it as \`- **YYYY-MM-DD** · **Title.**\``,
    ),
    ...misplaced.map(
      (entry) => `${where}:${entry.line}: dated ${entry.date}, belongs in its own month`,
    ),
    ...stale.map(
      (entry) =>
        `${where}:${entry.line}: no anchor for ${entry.date}; run \`${REGENERATE_COMMAND}\``,
    ),
  ];
}

function duplicateProblems(entries: readonly IndexEntry[]): string[] {
  const seen = new Set<string>();
  const found: string[] = [];
  for (const entry of entries) {
    if (seen.has(entry.anchor)) found.push(`two entries share the anchor ${entry.anchor}`);
    seen.add(entry.anchor);
  }
  return found;
}

interface IndexFiles {
  index: string;
  closedMonths: string;
}

function renderFiles(archives: readonly ArchiveFile[], adrs: readonly AdrRecord[]): IndexFiles {
  return { index: renderIndex(archives, adrs), closedMonths: renderClosedMonths(archives) };
}

function indexProblems(
  archives: readonly ArchiveFile[],
  expected: IndexFiles,
  current: IndexFiles,
): string[] {
  const found: string[] = [];
  const rows = new Set(`${current.index}${LINE_BREAK}${current.closedMonths}`.split(LINE_BREAK));
  const missing = entriesOf(archives).filter((entry) => !rows.has(entryRow(entry)));
  for (const entry of missing.slice(0, MAX_LISTED_PROBLEMS)) {
    found.push(`${INDEX_FILE}: entry ${entry.anchor} (${entry.title}) is missing from the index`);
  }
  if (missing.length > MAX_LISTED_PROBLEMS) {
    found.push(`${INDEX_FILE}: ${missing.length - MAX_LISTED_PROBLEMS} more entries are missing`);
  }
  if (found.length > 0) return found;
  if (current.index !== expected.index) found.push(`${INDEX_FILE}: index is stale`);
  if (current.closedMonths !== expected.closedMonths) {
    found.push(`${CLOSED_MONTHS_FILE}: closed months are stale`);
  }
  return found;
}

export function findProblems(
  archives: readonly ArchiveFile[],
  adrs: readonly AdrRecord[],
  current: IndexFiles | undefined,
): string[] {
  const expected = renderFiles(archives, adrs);
  const anchors = anchorsByMonth(archives);
  const found = [
    ...archives.flatMap(archiveProblems),
    ...duplicateProblems(entriesOf(archives)),
    ...adrs.flatMap((adr) => adrProblems(adr, anchors)),
  ];
  const bytes = Buffer.byteLength(expected.index);
  if (bytes > MAX_INDEX_BYTES) {
    found.push(`${INDEX_FILE}: ${bytes} bytes, over the ${MAX_INDEX_BYTES} byte limit`);
  }
  if (current !== undefined) found.push(...indexProblems(archives, expected, current));
  return found;
}

function readArchives(root: string): ArchiveFile[] {
  const dir = join(root, ARCHIVE_DIR);
  return readdirSync(dir)
    .flatMap((name) => {
      const month = ARCHIVE_FILE.exec(name)?.[1];
      if (month === undefined) return [];
      return [{ month, markdown: readFileSync(join(dir, name), 'utf8') }];
    })
    .sort((a, b) => a.month.localeCompare(b.month));
}

function readAdrs(root: string): AdrRecord[] {
  const dir = join(root, ADR_DIR);
  return readdirSync(dir)
    .filter((name) => ADR_FILE.test(name))
    .sort()
    .map((name) => parseAdr(name, readFileSync(join(dir, name), 'utf8')));
}

function report(problems: readonly string[]): never {
  for (const problem of problems) console.error(problem);
  console.error(`Fix the entries above, then run \`${REGENERATE_COMMAND}\` and commit the result.`);
  process.exit(FAILURE_EXIT_CODE);
}

export function checkProblems(root: string, base: string | undefined): string[] {
  const closedPath = join(root, CLOSED_MONTHS_FILE);
  const indexPath = join(root, INDEX_FILE);
  const stale = findProblems(readArchives(root), readAdrs(root), {
    index: existsSync(indexPath) ? readFileSync(indexPath, 'utf8') : '',
    closedMonths: existsSync(closedPath) ? readFileSync(closedPath, 'utf8') : '',
  });
  return [...presenceProblems(root, base), ...stale];
}

function check(root: string): void {
  const problems = checkProblems(root, process.env[BASE_VARIABLE]);
  if (problems.length > 0) report(problems);
}

function write(root: string): void {
  const anchored = readArchives(root).map((archive) => ({
    month: archive.month,
    markdown: withAnchors(archive.markdown),
  }));
  for (const archive of anchored) {
    writeFileSync(join(root, archivePath(archive.month)), archive.markdown);
  }
  const adrs = readAdrs(root);
  const files = renderFiles(anchored, adrs);
  writeFileSync(join(root, INDEX_FILE), files.index);
  writeFileSync(join(root, CLOSED_MONTHS_FILE), files.closedMonths);
  const problems = findProblems(anchored, adrs, undefined);
  if (problems.length > 0) report(problems);
}

if (isMain(import.meta.url)) {
  if (!existsSync(join(ROOT, ARCHIVE_DIR))) report([`${ARCHIVE_DIR} does not exist`]);
  if (process.argv.includes(CHECK_FLAG)) check(ROOT);
  else write(ROOT);
}
