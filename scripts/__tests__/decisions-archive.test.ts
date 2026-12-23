import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ARCHIVE_FILE,
  anchorFor,
  anchorLine,
  parseArchive,
  withAnchors,
} from '../codegen/decisions-archive';

const ROOT = join(import.meta.dirname, '../..');
const ARCHIVE_DIR = join(ROOT, 'docs/decisions');
const HASH_LENGTH = 16;
const MIGRATED_ENTRIES = 1078;
const MIGRATED_SECTIONS = 221;
const MANIFEST_LINE = /^([BH]) (\d{4}-\d{2}) ([0-9a-f]{16})$/;
const HEADING = /^## /;

interface Unit {
  kind: 'B' | 'H';
  month: string;
  hash: string;
}

function hashOf(text: string): string {
  return createHash('sha256').update(text).digest('hex').slice(0, HASH_LENGTH);
}

function unitsOf(month: string, markdown: string): Unit[] {
  const sections = markdown
    .split('\n')
    .filter((line) => HEADING.test(line))
    .map((line): Unit => ({ kind: 'H', month, hash: hashOf(line) }));
  const entries = parseArchive(markdown).map(
    (entry): Unit => ({ kind: 'B', month, hash: hashOf(entry.text) }),
  );
  return [...entries, ...sections];
}

function parseManifest(text: string): Unit[] {
  return text
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => {
      const match = MANIFEST_LINE.exec(line);
      return {
        kind: (match?.[1] ?? 'B') as 'B' | 'H',
        month: match?.[2] ?? '',
        hash: match?.[3] ?? '',
      };
    });
}

function manifestProblems(
  manifest: readonly Unit[],
  archives: ReadonlyMap<string, string>,
): string[] {
  const actual = [...archives].flatMap(([month, markdown]) => unitsOf(month, markdown));
  return manifest.flatMap((unit) => {
    const holders = actual.filter(
      (candidate) => candidate.kind === unit.kind && candidate.hash === unit.hash,
    );
    if (holders.length === 0) return [`${unit.kind} ${unit.month} ${unit.hash}: missing or edited`];
    if (holders.length > 1)
      return [`${unit.kind} ${unit.month} ${unit.hash}: in ${holders.length} places`];
    return holders[0]?.month === unit.month
      ? []
      : [`${unit.kind} ${unit.month} ${unit.hash}: moved to ${holders[0]?.month}`];
  });
}

function readArchives(): Map<string, string> {
  return new Map(
    readdirSync(ARCHIVE_DIR)
      .filter((name) => ARCHIVE_FILE.test(name))
      .map((name) => [
        ARCHIVE_FILE.exec(name)?.[1] ?? '',
        readFileSync(join(ARCHIVE_DIR, name), 'utf8'),
      ]),
  );
}

const ENTRY = '- **2026-11-18** · **Title.** Body line one.\n  Continuation.\n';

describe('anchors', () => {
  it('puts one anchor line before each dated bullet and keeps the bullet bytes', () => {
    const text = `# Decisions 2026-11\n\n${ENTRY}- **2026-11-17** · **Two.** Body.\n`;
    const anchored = withAnchors(text);
    const first = anchorFor('2026-11-18', '- **2026-11-18** · **Title.** Body line one.');
    expect(anchored).toContain(`${anchorLine(first)}\n- **2026-11-18**`);
    expect(anchored.split('\n').filter((line) => line.startsWith('<a id='))).toHaveLength(2);
    expect(anchored.replace(/^<a id="[^"]+"><\/a>\n/gm, '')).toBe(text);
  });

  it('is idempotent and repairs a wrong anchor', () => {
    const once = withAnchors(ENTRY);
    expect(withAnchors(once)).toBe(once);
    expect(withAnchors(once.replace(/<a id="[^"]+">/, '<a id="wrong">'))).toBe(once);
  });

  it('gives the same bullet the same anchor wherever it sits', () => {
    const a = parseArchive(withAnchors(ENTRY))[0];
    const b = parseArchive(withAnchors(`## A section\n\n${ENTRY}`))[0];
    expect(a?.anchor).toBe(b?.anchor);
    expect(a?.anchor).toBe(a?.expectedAnchor);
  });
});

describe('parseArchive', () => {
  it('ends a bullet at the next bullet, the next heading or an anchor, and drops trailing blanks', () => {
    const text = `${ENTRY}\n## Section\n\n- **2026-11-17** · **Two.** Body.\n\n`;
    expect(parseArchive(text).map((entry) => entry.text)).toEqual([
      '- **2026-11-18** · **Title.** Body line one.\n  Continuation.',
      '- **2026-11-17** · **Two.** Body.',
    ]);
  });

  it('reads the date and month of a bullet whose bold lead carries a note', () => {
    const [entry] = parseArchive('- **2026-06-19 (review convergence, #143)**: **Title.** Body.\n');
    expect([entry?.date, entry?.month]).toEqual(['2026-06-19', '2026-06']);
  });
});

describe('the migration manifest', () => {
  const manifest = parseManifest(readFileSync(join(ARCHIVE_DIR, 'archive-manifest.txt'), 'utf8'));
  const archives = readArchives();

  it('records every dated bullet and every section of the former single file', () => {
    expect(manifest.filter((unit) => unit.kind === 'B')).toHaveLength(MIGRATED_ENTRIES);
    expect(manifest.filter((unit) => unit.kind === 'H')).toHaveLength(MIGRATED_SECTIONS);
  });

  it('finds each one byte for byte in exactly one archive, the month it was filed under', () => {
    expect(manifestProblems(manifest, archives)).toEqual([]);
  });

  it('fails when an entry is edited', () => {
    const month = [...archives.keys()][0] ?? '';
    const changed = new Map(archives);
    changed.set(
      month,
      (archives.get(month) ?? '').replace(/(- \*\*\d{4}-\d{2}-\d{2}\*\* · )/, '$1edited '),
    );
    expect(manifestProblems(manifest, changed)).toHaveLength(1);
  });

  it('fails when an entry is deleted or sits in two archives', () => {
    const [firstMonth, secondMonth] = [...archives.keys()];
    const first = archives.get(firstMonth ?? '') ?? '';
    const [entry] = parseArchive(first);
    const removed = new Map(archives).set(firstMonth ?? '', first.replace(entry?.text ?? '', ''));
    expect(manifestProblems(manifest, removed)).toHaveLength(1);
    const copied = new Map(archives).set(
      secondMonth ?? '',
      `${archives.get(secondMonth ?? '') ?? ''}\n${entry?.text ?? ''}\n`,
    );
    expect(manifestProblems(manifest, copied)).toHaveLength(1);
  });
});
