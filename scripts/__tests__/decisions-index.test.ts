import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ARCHIVE_FILE, withAnchors } from '../codegen/decisions-archive';
import {
  type AdrRecord,
  type ArchiveFile,
  findProblems,
  parseAdr,
  parseDecisions,
  renderClosedMonths,
  renderIndex,
  titleOf,
} from '../codegen/decisions-index';

const ROOT = join(import.meta.dirname, '../..');
const MAX_INDEX_BYTES = 60_000;

const NOVEMBER = [
  '# Decisions 2026-11',
  '',
  '- **2026-11-18** · **The bridge reports nothing.** Body one. _Reversible: documentation only._',
  '- **2026-11-17** · **Pipes | in a title.** Body two with `a | b`.',
  '  Continuation line. _Reversible: delete the file._',
  '',
  '## 2026-11-09: the hero h1 sits at 36px',
  '',
  '- **2026-11-09** · **Stop control moves.** Body three. **Superseded (2026-11-13):** moved again.',
  '- **2026-11-08** · A plain first sentence with no bold title. More text.',
  '- **Follow-up, not done here:** an undated bullet.',
  '',
].join('\n');

const MAY = [
  '# Decisions 2026-05',
  '',
  '- **2026-05-31**: **Colon separator.** Body. **Superseded in part by the 2026-06-01 entry.**',
  '',
].join('\n');

const ADR = [
  '# 0010. The stack is locked',
  '',
  'Date: 2026-12-15',
  'Status: Accepted',
  'Locks: Next.js 16; pnpm only',
  'Rejects: GraphQL; Cloudflare Workers',
  'Log: [2026-11-18 the bridge](../decisions/2026-11.md#ANCHOR)',
  '',
  '## Context',
  '## Decision',
  '## Consequences',
  '## Revisit triggers',
  '## Enforced by',
  '',
].join('\n');

function archives(): ArchiveFile[] {
  return [
    { month: '2026-05', markdown: withAnchors(MAY) },
    { month: '2026-11', markdown: withAnchors(NOVEMBER) },
  ];
}

function adrFor(markdown: string): AdrRecord {
  return parseAdr('0010-stack-lock.md', markdown);
}

function validAdr(): AdrRecord {
  const [first] = parseDecisions(archives()[1]?.markdown ?? '');
  return adrFor(ADR.replace('ANCHOR', first?.anchor ?? ''));
}

describe('parseDecisions', () => {
  const entries = parseDecisions(NOVEMBER);

  it('reads one entry per dated bullet and skips undated bullets', () => {
    expect(entries.map((entry) => entry.date)).toEqual([
      '2026-11-18',
      '2026-11-17',
      '2026-11-09',
      '2026-11-08',
    ]);
  });

  it('takes the bold lead as the title and the first sentence when there is none', () => {
    expect(entries[0]?.title).toBe('Bridge reports nothing');
    expect(entries[3]?.title).toBe('Plain first sentence with n...');
  });

  it('classifies status from the Superseded marker', () => {
    expect(entries.map((entry) => entry.status)).toEqual([
      'active',
      'active',
      'superseded',
      'active',
    ]);
    expect(parseDecisions(MAY)[0]?.status).toBe('partly superseded');
  });

  it('reads a bullet whose date carries a note inside the bold lead', () => {
    const [entry] = parseDecisions(
      '- **2026-06-19 (review convergence, #143)**: **CI resolves Semgrep.** Body.\n',
    );
    expect(entry?.title).toBe('CI resolves Semgrep');
  });
});

describe('titleOf', () => {
  it('drops markup and cuts a long title with an ellipsis', () => {
    expect(titleOf('**`pnpm` runs a very long decision title that never ends.** Body.')).toBe(
      'Pnpm runs a very long decis...',
    );
  });
});

describe('parseAdr', () => {
  it('reads the number, status, locks, rejections, log links and sections', () => {
    const adr = validAdr();
    expect(adr).toMatchObject({
      number: '0010',
      title: 'The stack is locked',
      status: 'Accepted',
      locks: ['Next.js 16', 'pnpm only'],
      rejects: ['GraphQL', 'Cloudflare Workers'],
    });
    expect(adr.log[0]).toMatchObject({ month: '2026-11' });
    expect(adr.sections).toContain('Enforced by');
  });
});

describe('renderIndex', () => {
  const index = renderIndex(archives(), [validAdr()]);

  it('lists the entries of the newest month and links every older month with its count', () => {
    const closed = renderClosedMonths(archives());
    const rows = /^- \d{2}-\d{2} [0-9a-f]{4} /gm;
    const older = closed.match(rows) ?? [];
    expect(index).toContain('### 2026-11');
    expect(index).toContain(
      `- 2026-05: ${older.length} entries, [archive](docs/decisions/2026-05.md)`,
    );
    expect(closed).toContain('### 2026-05');
    expect((index.match(rows) ?? []).length + older.length).toBe(5);
  });

  it('marks a superseded entry in its row', () => {
    expect(index).toMatch(/^- 11-09 [0-9a-f]{4} \(superseded\) Stop control moves$/m);
  });

  it('lists what an accepted ADR locks and rejects, with a link to it', () => {
    expect(index).toContain('- [0010](docs/adr/0010-stack-lock.md): Next.js 16; pnpm only');
    expect(index).toContain('- [0010](docs/adr/0010-stack-lock.md): GraphQL; Cloudflare Workers');
  });

  it('leaves a superseded ADR out of the locked and rejected lists', () => {
    const superseded = { ...validAdr(), status: 'Superseded by 0012' };
    expect(renderIndex(archives(), [superseded])).not.toContain('GraphQL');
  });

  it('is deterministic', () => {
    expect(renderIndex(archives(), [validAdr()])).toBe(index);
  });
});

describe('findProblems', () => {
  const adrs = [validAdr()];
  const index = renderIndex(archives(), adrs);
  const closedMonths = renderClosedMonths(archives());
  const current = { index, closedMonths };

  it('finds nothing in a consistent tree', () => {
    expect(findProblems(archives(), adrs, current)).toEqual([]);
  });

  it('names an entry that the index lacks', () => {
    const seeded = index
      .split('\n')
      .filter((line) => !line.startsWith('- 11-17 '))
      .join('\n');
    expect(findProblems(archives(), adrs, { index: seeded, closedMonths })).toEqual([
      expect.stringMatching(
        /DECISIONS\.md: entry 2026-11-17-[0-9a-f]{4} \(Pipes \| in a title\) is missing/,
      ),
    ]);
  });

  it('flags a stale index that lists every entry', () => {
    expect(findProblems(archives(), adrs, { index: `${index}extra\n`, closedMonths })).toEqual([
      'DECISIONS.md: index is stale',
    ]);
  });

  it('flags stale closed months', () => {
    expect(
      findProblems(archives(), adrs, { index, closedMonths: `${closedMonths}extra\n` }),
    ).toEqual(['docs/decisions/closed-months.md: closed months are stale']);
  });

  it('flags an archive bullet that has no anchor', () => {
    const bare = [{ month: '2026-05', markdown: MAY }, archives()[1] as ArchiveFile];
    expect(findProblems(bare, adrs, undefined)).toEqual([
      expect.stringMatching(/2026-05\.md:\d+: no anchor for 2026-05-31; run `pnpm regenerate`/),
    ]);
  });

  it.each([
    ['dated without bold, above the first record', '- 2026-05-30: use X.', 2],
    ['undated, above the first record', '- **Use X.** Body.', 2],
    ['dated without bold, after a record', '- 2026-05-30: use X.', 5],
  ])('fails a record the index would drop, %s, and names its line', (_case, bullet, line) => {
    const lines = withAnchors(MAY).split('\n');
    lines.splice(line - 1, 0, bullet);
    const broken = [{ month: '2026-05', markdown: lines.join('\n') }, archives()[1] as ArchiveFile];
    expect(findProblems(broken, adrs, undefined)).toEqual([
      expect.stringContaining(`2026-05.md:${line}: not read as a record: ${bullet}`),
    ]);
  });

  it('flags a bullet filed under the wrong month', () => {
    const misfiled = [{ month: '2026-05', markdown: withAnchors(NOVEMBER) }];
    expect(findProblems(misfiled, [], undefined).join('\n')).toMatch(/belongs in its own month/);
  });

  it('flags an ADR link that names no entry', () => {
    const broken = adrFor(ADR.replace('ANCHOR', '2026-11-18-0000'));
    expect(findProblems(archives(), [broken], undefined)).toEqual([
      'docs/adr/0010-stack-lock.md: log link 2026-11.md#2026-11-18-0000 names no archive entry',
    ]);
  });

  it('flags an ADR without a required section', () => {
    const missing = adrFor(validAdrText().replace('## Enforced by\n', ''));
    expect(findProblems(archives(), [missing], undefined)).toEqual([
      'docs/adr/0010-stack-lock.md: no "## Enforced by" section',
    ]);
  });
});

function validAdrText(): string {
  const [first] = parseDecisions(archives()[1]?.markdown ?? '');
  return ADR.replace('ANCHOR', first?.anchor ?? '');
}

describe('the committed decision log', () => {
  const dir = join(ROOT, 'docs/decisions');
  const archivesOnDisk = readdirSync(dir)
    .filter((name) => ARCHIVE_FILE.test(name))
    .map((name) => ({
      month: ARCHIVE_FILE.exec(name)?.[1] ?? '',
      markdown: readFileSync(join(dir, name), 'utf8'),
    }));
  const adrDir = join(ROOT, 'docs/adr');
  const adrsOnDisk = readdirSync(adrDir)
    .filter((name) => /^\d{4}-.+\.md$/.test(name))
    .sort()
    .map((name) => parseAdr(name, readFileSync(join(adrDir, name), 'utf8')));
  const committed = readFileSync(join(ROOT, 'DECISIONS.md'), 'utf8');
  const closedMonths = readFileSync(join(dir, 'closed-months.md'), 'utf8');

  it('has an archive for every month the entries are dated in', () => {
    expect(existsSync(dir)).toBe(true);
    expect(archivesOnDisk.length).toBeGreaterThan(0);
  });

  it('has no problem, and DECISIONS.md is the index the generator produces', () => {
    expect(
      findProblems(archivesOnDisk, adrsOnDisk, { index: committed, closedMonths }),
      'run `pnpm regenerate`',
    ).toEqual([]);
    expect(committed).toBe(renderIndex(archivesOnDisk, adrsOnDisk));
  });

  it('keeps the index within its size limit', () => {
    expect(Buffer.byteLength(committed)).toBeLessThanOrEqual(MAX_INDEX_BYTES);
  });

  it('lists every dated bullet of every archive', () => {
    const dated = archivesOnDisk.flatMap((archive) =>
      archive.markdown.split('\n').filter((line) => /^- \*\*\d{4}-\d{2}-\d{2}/.test(line)),
    );
    expect(`${committed}${closedMonths}`.match(/^- \d{2}-\d{2} [0-9a-f]{4} /gm)).toHaveLength(
      dated.length,
    );
  });
});
