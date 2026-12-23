import { createHash } from 'node:crypto';

export const ARCHIVE_DIR = 'docs/decisions';
export const ARCHIVE_FILE = /^(\d{4}-\d{2})\.md$/;

const LINE_BREAK = '\n';
const ENTRY_START = /^- \*\*(\d{4}-\d{2}-\d{2})/;
const ANCHOR_LINE = /^<a id="([^"]+)"><\/a>$/;
const HEADING = /^## /;
const LIST_ITEM = /^[-*+] /;
const DATED_ITEM = /^[-*+] \W*\d{4}-\d{2}-\d{2}/;
const MONTH_LENGTH = 7;
const ANCHOR_HASH_LENGTH = 4;
const HASH_ALGORITHM = 'sha1';
const HASH_ENCODING = 'hex';

export interface ArchiveEntry {
  date: string;
  month: string;
  firstLine: string;
  text: string;
  anchor: string | undefined;
  expectedAnchor: string;
  line: number;
}

export function anchorFor(date: string, firstLine: string): string {
  const digest = createHash(HASH_ALGORITHM).update(firstLine).digest(HASH_ENCODING);
  return `${date}-${digest.slice(0, ANCHOR_HASH_LENGTH)}`;
}

export function anchorLine(anchor: string): string {
  return `<a id="${anchor}"></a>`;
}

function trimTrailingBlanks(lines: readonly string[]): string[] {
  const kept = [...lines];
  while (kept.length > 0 && (kept.at(-1) ?? '').trim() === '') kept.pop();
  return kept;
}

interface OpenEntry {
  date: string;
  anchor: string | undefined;
  lines: string[];
  line: number;
}

function close(open: OpenEntry | undefined): ArchiveEntry | undefined {
  if (open === undefined) return undefined;
  const lines = trimTrailingBlanks(open.lines);
  const firstLine = lines[0] ?? '';
  return {
    date: open.date,
    month: open.date.slice(0, MONTH_LENGTH),
    firstLine,
    text: lines.join(LINE_BREAK),
    anchor: open.anchor,
    expectedAnchor: anchorFor(open.date, firstLine),
    line: open.line,
  };
}

export function parseArchive(markdown: string): ArchiveEntry[] {
  const entries: ArchiveEntry[] = [];
  let open: OpenEntry | undefined;
  let pendingAnchor: string | undefined;
  const flush = () => {
    const entry = close(open);
    if (entry !== undefined) entries.push(entry);
    open = undefined;
  };
  markdown.split(LINE_BREAK).forEach((line, index) => {
    const anchor = ANCHOR_LINE.exec(line);
    const start = ENTRY_START.exec(line);
    if (anchor !== null) {
      flush();
      pendingAnchor = anchor[1];
    } else if (start !== null) {
      flush();
      open = { date: start[1] ?? '', anchor: pendingAnchor, lines: [line], line: index + 1 };
      pendingAnchor = undefined;
    } else if (HEADING.test(line)) {
      flush();
    } else if (open !== undefined) {
      open.lines.push(line);
    }
  });
  flush();
  return entries;
}

export function unreadRecords(markdown: string): { line: number; text: string }[] {
  let insideEntry = false;
  return markdown.split(LINE_BREAK).flatMap((text, index) => {
    if (ENTRY_START.test(text)) {
      insideEntry = true;
      return [];
    }
    if (ANCHOR_LINE.test(text) || HEADING.test(text)) insideEntry = false;
    const unread = LIST_ITEM.test(text) && (!insideEntry || DATED_ITEM.test(text));
    return unread ? [{ line: index + 1, text }] : [];
  });
}

export function withAnchors(markdown: string): string {
  const out: string[] = [];
  for (const line of markdown.split(LINE_BREAK)) {
    if (ANCHOR_LINE.test(line)) continue;
    const start = ENTRY_START.exec(line);
    if (start !== null) out.push(anchorLine(anchorFor(start[1] ?? '', line)));
    out.push(line);
  }
  return out.join(LINE_BREAK);
}
