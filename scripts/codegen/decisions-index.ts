#!/usr/bin/env tsx
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isMain } from '../lib/is-main';
import {
  ARCHIVE_DIR,
  ARCHIVE_FILE,
  type ArchiveEntry,
  parseArchive,
  withAnchors,
} from './decisions-archive';

const ROOT = join(import.meta.dirname, '../..');
const INDEX_FILE = 'DECISIONS.md';
const ADR_DIR = 'docs/adr';
const COMMAND = 'pnpm decisions:index';
const CHECK_FLAG = '--check';
const LINE_BREAK = '\n';
const FAILURE_EXIT_CODE = 1;
const MAX_TITLE_LENGTH = 30;
const ELLIPSIS = '...';
const MAX_INDEX_BYTES = 60_000;
const MAX_ADR_BYTES = 6 * 1024;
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

function monthSections(archives: readonly ArchiveFile[]): string[] {
  const months = [...archives].sort((a, b) => b.month.localeCompare(a.month));
  return months.flatMap((archive) => {
    const entries = byDateDescending(parseDecisions(archive.markdown));
    return [
      `### ${archive.month}: ${entries.length} entries, [archive](${archivePath(archive.month)})`,
      '',
      ...entries.map(entryRow),
      '',
    ];
  });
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
    'Was it rejected? Scan "Locked and rejected", open the ADR it names, then the log entries the ADR links. Find an older or smaller decision in "Entries by month": a row is `MM-DD id title`, and its archive anchor is `#YYYY-MM-DD-id` in that month file.',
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

function adrProblems(adr: AdrRecord, archives: readonly ArchiveFile[]): string[] {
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
    const archive = archives.find((candidate) => candidate.month === link.month);
    const anchors = archive === undefined ? [] : parseDecisions(archive.markdown);
    if (!anchors.some((entry) => entry.anchor === link.anchor)) {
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
    ...misplaced.map(
      (entry) => `${where}:${entry.line}: dated ${entry.date}, belongs in its own month`,
    ),
    ...stale.map(
      (entry) => `${where}:${entry.line}: no anchor for ${entry.date}; run \`${COMMAND}\``,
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

function indexProblems(
  archives: readonly ArchiveFile[],
  expected: string,
  current: string,
): string[] {
  const found: string[] = [];
  const missing = entriesOf(archives).filter((entry) => !current.includes(entryRow(entry)));
  for (const entry of missing.slice(0, MAX_LISTED_PROBLEMS)) {
    found.push(`${INDEX_FILE}: entry ${entry.anchor} (${entry.title}) is missing from the index`);
  }
  if (missing.length > MAX_LISTED_PROBLEMS) {
    found.push(`${INDEX_FILE}: ${missing.length - MAX_LISTED_PROBLEMS} more entries are missing`);
  }
  if (found.length === 0 && current !== expected) found.push(`${INDEX_FILE}: index is stale`);
  return found;
}

export function findProblems(
  archives: readonly ArchiveFile[],
  adrs: readonly AdrRecord[],
  current: string | undefined,
): string[] {
  const expected = renderIndex(archives, adrs);
  const found = [
    ...archives.flatMap(archiveProblems),
    ...duplicateProblems(entriesOf(archives)),
    ...adrs.flatMap((adr) => adrProblems(adr, archives)),
  ];
  if (Buffer.byteLength(expected) > MAX_INDEX_BYTES) {
    found.push(
      `${INDEX_FILE}: ${Buffer.byteLength(expected)} bytes, over the ${MAX_INDEX_BYTES} byte limit`,
    );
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
  console.error(`Fix the entries above, then run \`${COMMAND}\` and commit the result.`);
  process.exit(FAILURE_EXIT_CODE);
}

function check(root: string): void {
  const problems = findProblems(
    readArchives(root),
    readAdrs(root),
    readFileSync(join(root, INDEX_FILE), 'utf8'),
  );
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
  writeFileSync(join(root, INDEX_FILE), renderIndex(anchored, adrs));
  const problems = findProblems(anchored, adrs, undefined);
  if (problems.length > 0) report(problems);
}

if (isMain(import.meta.url)) {
  if (!existsSync(join(ROOT, ARCHIVE_DIR))) report([`${ARCHIVE_DIR} does not exist`]);
  if (process.argv.includes(CHECK_FLAG)) check(ROOT);
  else write(ROOT);
}
