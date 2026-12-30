import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type CityFile, readCity } from '@/features/home/github/model/city-record';
import { parseCitySnapshot } from '@/features/home/github/model/city-snapshot';
import * as redis from '@/lib/redis/redis';
import { FakeRedis } from '@/tests/support/fake-redis';
import {
  buildCityFile,
  departedRepos,
  main,
  type PullNode,
  publishedTitle,
  renderCityFile,
  searchesFor,
  searchNodes,
  untilFor,
} from '../codegen/generate-github-city.ts';

const KEY = 'city:snapshot';
const SPAWN_TIMEOUT_MS = 30_000;
const EM_DASH = String.fromCodePoint(0x2014);
const EN_DASH = String.fromCodePoint(0x2013);

const node = (number: number, over: Partial<PullNode> = {}): PullNode => ({
  number,
  title: `feat(site): add part ${String.fromCodePoint(96 + number)}`,
  createdAt: '2026-05-01T10:00:00Z',
  mergedAt: '2026-05-02T12:00:00Z',
  closedAt: null,
  additions: 7,
  deletions: 3,
  changedFiles: 4,
  repository: { nameWithOwner: 'erikunha/portfolio', isPrivate: false, visibility: 'PUBLIC' },
  author: { login: 'erikunha', __typename: 'User' },
  commits: { totalCount: 2 },
  lastCommit: { nodes: [{ commit: { statusCheckRollup: { contexts: { totalCount: 5 } } } }] },
  ...over,
});

const inRepo = (nameWithOwner: string, over: Partial<PullNode['repository']> = {}) => ({
  repository: { nameWithOwner, isPrivate: false, visibility: 'PUBLIC', ...over },
});

const open = (number: number, createdAt = '2026-05-01T10:00:00Z') =>
  node(number, { createdAt, mergedAt: null });

const page = (nodes: PullNode[], issueCount: number, hasNextPage: boolean) => ({
  data: { search: { issueCount, pageInfo: { hasNextPage }, nodes } },
});

const build = (nodes: PullNode[], until = '2026-05-09') => buildCityFile(nodes, until).file;

const snapshot = (nodes: PullNode[], until = '2026-05-09') =>
  parseCitySnapshot(build(nodes, until));

describe('searchNodes', () => {
  it('joins every page', () => {
    expect(searchNodes([page([node(1)], 2, true), page([node(2)], 2, false)])).toHaveLength(2);
  });

  it.each([
    ['the last page is missing', [page([node(1)], 1, true)]],
    ['fewer records arrive than the search counts', [page([node(1)], 2, false)]],
    ['an answer has no search', [{ data: {} }]],
  ])('refuses when %s', (_name, pages) => {
    expect(() => searchNodes(pages)).toThrow('a page is missing');
  });

  it.each([1000, 1001])(
    'refuses a slice of %d results, at or past what one search returns',
    (count) => {
      expect(() => searchNodes([page([node(1)], count, false)])).toThrow(`${count} results`);
    },
  );
});

describe('searchesFor', () => {
  it('asks for every public pull request of the owner, merged by month and open', () => {
    expect(searchesFor('2026-03-15')).toEqual(
      [
        'is:merged merged:2025-03-15..2025-03-31',
        'is:merged merged:2025-04-01..2025-04-30',
        'is:merged merged:2025-05-01..2025-05-31',
        'is:merged merged:2025-06-01..2025-06-30',
        'is:merged merged:2025-07-01..2025-07-31',
        'is:merged merged:2025-08-01..2025-08-31',
        'is:merged merged:2025-09-01..2025-09-30',
        'is:merged merged:2025-10-01..2025-10-31',
        'is:merged merged:2025-11-01..2025-11-30',
        'is:merged merged:2025-12-01..2025-12-31',
        'is:merged merged:2026-01-01..2026-01-31',
        'is:merged merged:2026-02-01..2026-02-28',
        'is:merged merged:2026-03-01..2026-03-16',
        'is:open',
      ].map((rest) => `author:erikunha is:pr is:public ${rest}`),
    );
  });
});

describe('buildCityFile', () => {
  it('writes one record in the published column order', () => {
    expect(build([node(1)])).toEqual({
      since: '2025-05-10',
      until: '2026-05-09',
      repos: ['portfolio'],
      checks: [5],
      additions: 7,
      items: [[1, 10, 2, '2026-05-02', 0, 'Add part a', 0, 0, 4]],
    });
  });

  it('sums additions once per published merge across repositories, even with a hidden title', () => {
    const merged = node(1, { additions: 13, mergedAt: '2025-05-10T04:00:00Z' });
    const file = build([
      open(1),
      merged,
      merged,
      node(1, { ...inRepo('acme/widgets'), additions: 29, title: 'fix: production harness' }),
      open(2),
      node(3, { mergedAt: '2025-05-10T02:00:00Z' }),
      node(4, { mergedAt: '2026-05-10T04:00:00Z' }),
      node(5, inRepo('acme/secret', { isPrivate: true })),
      node(6, inRepo('acme/harness-setup')),
      node(7, { author: { login: 'someone', __typename: 'User' } }),
    ]);
    expect(file.additions).toBe(42);
    expect(file.checks).toEqual([5, 5]);
    expect(file.items.map((item) => [item[5], item[6]])).toEqual([
      ['Add part a', 0],
      [null, 0],
      ['Add part b', 1],
      ['Add part d', 1],
    ]);
    expect(JSON.parse(renderCityFile(file)).additions).toBe(42);
  });

  it.each([
    { additions: -1 },
    { deletions: -1 },
    { additions: 0.5, deletions: 0.5 },
    { additions: Number.NaN },
    { deletions: Number.POSITIVE_INFINITY },
    { additions: Number.MAX_SAFE_INTEGER, deletions: 1 },
    { additions: null },
    { deletions: '3' },
  ])('refuses invalid line counts %j before combining them', (counts) => {
    expect(() => build([node(1, counts as Partial<PullNode>)])).toThrow('github city: line counts');
  });

  it('refuses an additions total outside the safe integer range', () => {
    const largest = node(1, { additions: Number.MAX_SAFE_INTEGER, deletions: 0 });
    expect(() => build([largest, node(2)])).toThrow('github city: line counts');
  });

  it('keeps one total of checks for each repository, over its merged records', () => {
    const elsewhere = inRepo('acme/widgets');
    const built = build([node(1), node(2), node(3, elsewhere), node(4, { mergedAt: null })]);
    expect(built.repos).toEqual(['acme/widgets', 'portfolio']);
    expect(built.checks).toEqual([5, 10]);
    expect(built.items.every((item) => item.length === 9)).toBe(true);
  });

  it('counts no checks when the last commit ran none', () => {
    const bare = node(1, { lastCommit: { nodes: [{ commit: { statusCheckRollup: null } }] } });
    expect(build([bare]).checks).toEqual([0]);
  });

  it('keeps what merged in the year to the closing day, by the day in Sao Paulo', () => {
    const file = build(
      [
        node(1, { mergedAt: '2025-05-10T02:00:00Z' }),
        node(2, { mergedAt: '2025-05-10T04:00:00Z' }),
        node(3, { mergedAt: '2026-05-10T02:00:00Z' }),
      ],
      '2026-05-09',
    );
    expect(file.items.map((item) => [item[0], item[3]])).toEqual([
      [2, '2025-05-10'],
      [3, '2026-05-09'],
    ]);
  });

  it('keeps every pull request still open, however old, and none closed', () => {
    const file = build([
      open(1, '2024-01-02T10:00:00Z'),
      node(2, { mergedAt: null, closedAt: '2026-05-03T10:00:00Z' }),
      node(3, { mergedAt: '2026-06-01T10:00:00Z' }),
    ]);
    expect(file.items.map((item) => [item[0], item[6]])).toEqual([
      [1, 1],
      [3, 1],
    ]);
  });

  it('names a repository of another owner with its owner, so that names stay apart', () => {
    const file = build([node(1), node(2, inRepo('acme/portfolio'))]);
    expect(file.repos).toEqual(['acme/portfolio', 'portfolio']);
    expect(file.items.map((item) => [item[0], file.repos[item[7]]])).toEqual([
      [2, 'acme/portfolio'],
      [1, 'portfolio'],
    ]);
  });

  it.each([
    ['private', { isPrivate: true, visibility: 'PRIVATE' }],
    ['internal', { visibility: 'INTERNAL' }],
    ['marked private', { isPrivate: true }],
  ])('drops all of a record whose repository is %s', (_name, over) => {
    const { file, hidden } = buildCityFile(
      [node(1), node(2, inRepo('acme/secret', over))],
      '2026-05-09',
    );
    expect(JSON.stringify([file, hidden])).not.toContain('secret');
    expect(file.items).toHaveLength(1);
  });

  it('keeps no record of a bot or of another author', () => {
    const file = build([
      node(1, { author: { login: 'erikunha', __typename: 'Bot' } }),
      node(2, { author: { login: 'someone', __typename: 'User' } }),
      node(3, { author: null }),
    ]);
    expect(file.items).toEqual([]);
  });

  it('drops a repository whose name cannot be published', () => {
    const { file, hidden } = buildCityFile(
      [node(1), node(2, inRepo('acme/harness-setup'))],
      '2026-05-09',
    );
    expect(file.repos).toEqual(['portfolio']);
    expect(hidden).toEqual({ 'repository: private tooling': 1 });
  });

  it('counts a pull request once, as merged, when two searches return it', () => {
    const file = build([node(1), open(1)]);
    expect(file.items.map((item) => item[6])).toEqual([0]);
  });
});

describe('untilFor', () => {
  it.each([
    ['the scheduled run at 00:10', '2026-12-28T03:10:00Z', '2026-12-27'],
    ['a run by hand at midday', '2026-12-28T15:00:00Z', '2026-12-27'],
    ['the hour before midnight in Sao Paulo', '2026-12-28T02:00:00Z', '2026-12-26'],
    ['the first day of a year', '2027-01-01T03:10:00Z', '2026-12-31'],
    ['the first of March', '2028-03-01T03:10:00Z', '2028-02-29'],
  ])('ends the day before %s', (_name, now, until) => {
    expect(untilFor(undefined, new Date(now))).toBe(until);
  });

  it('takes the day asked for by hand, up to the day before', () => {
    const now = new Date('2026-07-01T12:00:00Z');
    expect(untilFor('2026-03-31', now)).toBe('2026-03-31');
    expect(untilFor('2026-06-30', now)).toBe('2026-06-30');
  });

  it.each(['2026-07-01', '2026-07-02', 'soon', '2026-13-01'])('refuses %s', (asked) => {
    expect(() => untilFor(asked, new Date('2026-07-01T12:00:00Z'))).toThrow('is not a day');
  });
});

describe('publishedTitle', () => {
  it('publishes no title it cannot judge', () => {
    expect(publishedTitle('fix: \u4fee\u590d').reason).toBe('unjudged');
    expect(publishedTitle('fix: \u4fee\u590d').title).toBeNull();
    expect(
      publishedTitle('feat: ship it', [
        {
          name: 'client',
          hits: () => {
            throw new Error();
          },
        },
      ]).reason,
    ).toBe('unjudged');
  });

  it('drops the type prefix and capitalises the first letter', () => {
    expect(publishedTitle('fix(shell): keep the last line')).toEqual({
      title: 'Keep the last line',
      reason: null,
    });
  });

  it.each([
    [`fix: one thing ${EM_DASH} and another`, 'One thing, and another'],
    [`fix: one thing ${EN_DASH} and another`, 'One thing, and another'],
    [`fix: one thing${EM_DASH}and another`, 'One thing, and another'],
    [`docs: the 2023${EN_DASH}2025 role`, 'The 2023-2025 role'],
  ])('turns the long dash of "%s" into punctuation', (raw, title) => {
    expect(publishedTitle(raw)).toEqual({ title, reason: null });
  });

  it('still hides a title with a long dash for any other reason', () => {
    expect(publishedTitle(`feat: harness ${EM_DASH} setup`).reason).toBe('private tooling');
  });

  it.each([
    ['work number', 'test: Phase 2, contact paths'],
    ['work number', 'docs: ship Spec 1.5 gate'],
    ['work number', 'feat: task 0 discovery'],
    ['work number', 'feat: CSS system M1'],
    ['work number', 'chore: buy headroom (P3-8)'],
    ['work number', 'feat: Unit C-b runner'],
    ['work number', 'feat: close FR-012'],
    ['private tooling', 'feat: port the Claude Code setup'],
    ['private tooling', 'fix: production harness'],
    ['private tooling', 'docs: formalise the spec files'],
    ['work number', 'feat: R106 git log rail'],
    ['work number', 'feat: r106 section registry'],
    ['private tooling', 'docs: de-emphasize the 12-agent system'],
    ['work number', 'fix: close the PF01 gaps'],
    ['work number', 'feat: the docs route (PR-D)'],
    ['work number', 'feat: the rest of ABC-007, the adapter'],
    ['work number', 'feat: the Phase IV extension lands'],
    ['work number', 'docs: extract procedures (WS7)'],
    ['work number', 'ci: visual evaluation (D1)'],
    ['work number', 'fix: audit and Phase B fixes'],
    ['private tooling', 'chore: repoint dead skill triggers'],
    ['private tooling', 'fix: bash-guard exit code'],
    ['private tooling', 'fix: architect-gate reads verdicts'],
    ['private tooling', 'fix: stop phantom agent worktrees'],
    ['private tooling', 'docs: drop docs/superpowers'],
    ['private tooling', 'docs: keep the workstream specs'],
  ])('hides a %s: %s', (reason, title) => {
    expect(publishedTitle(title)).toEqual({ title: null, reason });
  });

  it.each([
    ['feat: sync the profile with a new employer', 'Sync the profile with a new employer'],
    ['fix(content): align the facts with the resume', 'Align the facts with the resume'],
    ['feat: offer visa sponsorship', 'Offer visa sponsorship'],
  ])('publishes "%s", wording that only site copy avoids', (raw, title) => {
    expect(publishedTitle(raw)).toEqual({ title, reason: null });
  });

  it('hides a title that names the client', () => {
    const claim = {
      name: 'made-up client name',
      hits: (text: string) => (/zorblax/i.test(text) ? ['zorblax'] : []),
    };

    expect(publishedTitle('feat: ship the Zorblax dashboard', [claim])).toEqual({
      title: null,
      reason: 'confidential name',
    });
    expect(publishedTitle('feat: ship the dashboard', [claim]).title).toBe('Ship the dashboard');
  });

  it.each([
    'fix: canonical links',
    'fix: keep the e2e specs',
    'perf: 400 ms faster',
    'fix: h2 sizes',
    'fix: verify SHA-256 and ISO-8601 dates',
  ])('keeps "%s"', (title) => {
    expect(publishedTitle(title).reason).toBeNull();
  });
});

describe('the committed city file', () => {
  it('holds no title the rules refuse', () => {
    const { items } = JSON.parse(
      readFileSync(resolve(import.meta.dirname, '../../public/city.json'), 'utf8'),
    ) as CityFile;
    const refused = items.filter((item) => item[5] && publishedTitle(item[5]).reason);
    expect(refused.map((item) => [item[7], item[0]])).toEqual([]);
  });
});

describe('renderCityFile', () => {
  const file = build([node(1), node(2)]);

  it('writes text that reads back as the same file', () => {
    expect(JSON.parse(renderCityFile(file))).toEqual(file);
  });

  it('round-trips zero additions for a deletion-only merge', () => {
    const deletion = build([node(1, { additions: 0 }), open(2)]);
    expect(JSON.parse(renderCityFile(deletion))).toEqual({ ...deletion, additions: 0 });
  });

  it('round-trips a legacy file with no additions total', () => {
    const legacy: CityFile = { ...file };
    delete legacy.additions;
    expect(JSON.parse(renderCityFile(legacy))).toStrictEqual(legacy);
  });

  it('refuses a file that does not read back', () => {
    expect(() => renderCityFile({ ...file, until: '' })).toThrow('city snapshot: until');
  });
  const noisy = (count: number, length: number) => {
    let seed = 1;
    const noise = () =>
      Array.from({ length }, () => {
        seed = (seed * 48271) % 2147483647;
        return String.fromCharCode(97 + (seed % 26));
      }).join('');
    const big: CityFile = {
      ...file,
      items: Array.from({ length: count }, (_, i) => [
        i + 1,
        (i * 7919) % 100_003,
        (i * 613) % 997,
        file.until,
        0,
        noise(),
        0,
        0,
        4,
      ]),
    };
    return big;
  };

  it('drops the titles of the oldest records instead of outgrowing the limit', () => {
    const big = noisy(300, 200);
    const fitted = renderCityFile(big);
    const restored = JSON.parse(fitted) as CityFile;
    expect(restored.additions).toBe(14);
    const titles = restored.items.map((item) => item[5]);
    const dropped = titles.findIndex((title) => title !== null);
    expect(gzipSync(fitted).byteLength).toBeLessThan(20 * 1024);
    expect(titles).toHaveLength(300);
    expect(dropped).toBeGreaterThan(0);
    expect(titles.slice(dropped)).not.toContain(null);
    expect(titles.slice(dropped)).toEqual(big.items.slice(dropped).map((item) => item[5]));
  });

  it('holds a year of 1,500 records under the limit, dropping only the oldest titles', () => {
    const year = build(
      Array.from({ length: 1500 }, (_, i) =>
        node(i + 1, {
          title: `feat: rework step ${(i * 7919) % 1009} of the job that counts records`,
          additions: (i * 7919) % 2003,
          deletions: (i * 6007) % 499,
          commits: { totalCount: (i * 613) % 37 },
          mergedAt: new Date(Date.UTC(2025, 5, 1) + i * 18_000_000).toISOString(),
        }),
      ),
    );
    const fitted = renderCityFile(year);
    expect(gzipSync(fitted).byteLength).toBeLessThan(20 * 1024);
    expect(parseCitySnapshot(JSON.parse(fitted)).pulls.filter((pull) => !pull.open)).toHaveLength(
      1500,
    );
  });

  it('refuses a file that does not fit even without any title', () => {
    const wide = (i: number, step: number) => (i * step) % 999_999_999_989;
    const big = build(
      Array.from({ length: 1500 }, (_, i) =>
        node(i + 1, {
          additions: wide(i + 1, 7_919_000_003),
          commits: { totalCount: wide(i + 1, 6_007_000_009) },
        }),
      ),
    );
    expect(() => renderCityFile(big)).toThrow('gzip');
  });
});

describe('the number of files', () => {
  it('is kept in the record beside the lines', () => {
    const built = build([node(1, { changedFiles: 100 })]);
    expect(readCity(built).pulls[0]).toMatchObject({ size: 10, files: 100 });
  });
});

describe('departedRepos', () => {
  const before = snapshot([node(1), node(2), node(3, inRepo('acme/widgets'))]);
  const kept = (nodes: PullNode[], until?: string) => snapshot(nodes, until);
  const public_ = (repo: string) => repo;
  const gone = () => null;

  it('refuses when a record of a repository still listed is gone', () => {
    const next = kept([node(1), node(3, inRepo('acme/widgets'))]);
    expect(() => departedRepos(before, next, gone)).toThrow('1 merged records are gone');
  });

  it('refuses when a whole repository that is still public is gone', () => {
    expect(() => departedRepos(before, kept([node(1), node(2)]), public_)).toThrow('are gone');
  });

  it('lets a repository that is no longer public leave, and names it', () => {
    expect(departedRepos(before, kept([node(1), node(2)]), gone)).toEqual(['acme/widgets']);
  });

  it('names a repository that held only open records and is no longer public', () => {
    const held = snapshot([
      node(1),
      open(2),
      node(3, { mergedAt: null, ...inRepo('acme/widgets') }),
    ]);
    expect(departedRepos(held, kept([node(1), open(2)]), gone)).toEqual(['acme/widgets']);
    expect(departedRepos(held, kept([node(1), open(2)]), public_)).toEqual([]);
  });

  it('matches the records of a renamed repository under its new name', () => {
    const renamed = () => 'acme/gadgets';
    const moved = [node(1), node(2), node(3, inRepo('acme/gadgets'))];
    expect(departedRepos(before, kept(moved), renamed)).toEqual(['acme/widgets']);
    expect(() => departedRepos(before, kept([node(1), node(2)]), renamed)).toThrow('are gone');
  });

  it('asks nothing of records that left the window or were open', () => {
    const open_ = snapshot([node(1), open(2)]);
    expect(departedRepos(open_, kept([node(1)]), public_)).toEqual([]);
    const later = kept([node(9, { mergedAt: '2027-06-01T12:00:00Z' })], '2027-06-09');
    expect(departedRepos(before, later, public_)).toEqual([]);
  });
});

describe('main', () => {
  let folder: string;
  let output: string;
  let store: FakeRedis;

  const stored = async () =>
    (await store.get(KEY)) as { current: CityFile; previous: CityFile | null } | null;
  const hold = (current: CityFile) => store.set(KEY, { current, previous: null });

  const answerWith = (pages: unknown[]) => {
    const gh = join(folder, 'gh');
    const print = (answer: unknown) => `cat <<'JSON'\n${JSON.stringify(answer)}\nJSON`;
    writeFileSync(
      gh,
      `#!/bin/sh\ncase "$*" in\n*'additions deletions changedFiles'*)\n${print(pages)}\n;;\n*) echo 'the size of the diff was not asked for' >&2; exit 1\n;;\nesac\n`,
    );
    chmodSync(gh, 0o755);
  };
  const recent = (number: number) =>
    node(number, { mergedAt: new Date(Date.now() - 86_400_000).toISOString() });
  const today = () => untilFor(undefined, new Date());

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'github-city-'));
    output = join(folder, 'city.json');
    vi.stubEnv('PATH', `${folder}${delimiter}${process.env.PATH}`);
    vi.spyOn(console, 'log').mockReturnValue(undefined);
    store = new FakeRedis();
    vi.spyOn(redis, 'getRedis').mockReturnValue(
      store as unknown as ReturnType<typeof redis.getRedis>,
    );
    vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://redis.example');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'token-of-the-test');
    vi.stubEnv('EVAL_PUBLISH', '1');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    rmSync(folder, { recursive: true });
  });

  it('writes the file from what gh answers', async () => {
    answerWith([page([node(1)], 2, true), page([node(2)], 2, false)]);
    await main(output, ['2026-05-09']);
    expect(JSON.parse(readFileSync(output, 'utf8')).items).toHaveLength(2);
    expect(await stored()).toBeNull();
  });

  it('leaves the file untouched when a page is missing', async () => {
    answerWith([page([node(1)], 1, false)]);
    await main(output, ['2026-05-09']);
    const before = readFileSync(output, 'utf8');
    answerWith([page([node(1), node(2)], 3, true)]);
    await expect(main(output, ['2026-05-09'])).rejects.toThrow('a page is missing');
    expect(readFileSync(output, 'utf8')).toBe(before);
  });

  it('creates no file when the first run misses a page', async () => {
    answerWith([page([node(1)], 2, true)]);
    await expect(main(output, ['2026-05-09'])).rejects.toThrow('a page is missing');
    expect(existsSync(output)).toBe(false);
  });

  it('publishes one value holding today and the day before', async () => {
    const before = build([recent(1)], untilFor(undefined, new Date(Date.now() - 86_400_000)));
    await hold(before);
    answerWith([page([recent(1), recent(2)], 2, false)]);
    await main(output, ['--publish']);
    expect(await stored()).toEqual({
      current: expect.objectContaining({ until: today() }),
      previous: before,
    });
    expect(existsSync(output)).toBe(false);
  });

  const answerByQuery = (pages: unknown[], repository: unknown) => {
    const gh = join(folder, 'gh');
    const print = (answer: unknown) => `cat <<'JSON'\n${JSON.stringify(answer)}\nJSON`;
    writeFileSync(
      gh,
      `#!/bin/sh\ncase "$*" in\n*owner=*)\n${print([{ data: { repository } }])}\n;;\n*)\n${print(pages)}\n;;\nesac\n`,
    );
    chmodSync(gh, 0o755);
  };
  const lately = () => new Date(Date.now() - 86_400_000).toISOString();
  const elsewhere = (number: number, name: string, mergedAt: string | null) =>
    node(number, { mergedAt, createdAt: lately(), ...inRepo(name) });

  it('drops the day before when a repository with only open records turns private', async () => {
    await hold(build([recent(1), elsewhere(3, 'acme/widgets', null)], today()));
    answerByQuery([page([recent(1)], 1, false)], { isPrivate: true, visibility: 'PRIVATE' });
    await main(output, ['--publish']);
    expect((await stored())?.previous).toBeNull();
  });

  it('follows a renamed repository and drops the value that holds the old name', async () => {
    await hold(build([recent(1), elsewhere(3, 'acme/widgets', lately())], today()));
    const moved = { nameWithOwner: 'acme/gadgets', isPrivate: false, visibility: 'PUBLIC' };
    answerByQuery([page([recent(1), elsewhere(3, 'acme/gadgets', lately())], 2, false)], moved);
    await main(output, ['--publish']);
    expect((await stored())?.current.repos).toEqual(['acme/gadgets', 'portfolio']);
    expect((await stored())?.previous).toBeNull();
  });

  it.each([false, true])(
    'drops an edition that contains a title now withheld, repeat today: %s',
    async (repeat) => {
      const before = build([recent(1)], untilFor(undefined, new Date(Date.now() - 86_400_000)));
      const [item] = before.items;
      if (!item) throw new Error('the earlier edition needs a pull request');
      item[5] = 'Internal sprint 92';
      if (repeat) await store.set(KEY, { current: build([recent(1)], today()), previous: before });
      else await hold(before);
      answerWith([page([{ ...recent(1), title: item[5] }], 1, false)]);
      await main(output, ['--publish']);
      const published = await stored();
      expect(published?.current.items[0]?.[5]).toBeNull();
      expect(published?.previous).toBeNull();
    },
  );

  it('keeps the day before when the run repeats on the same day', async () => {
    const yesterday = build([recent(1)], untilFor(undefined, new Date(Date.now() - 86_400_000)));
    await store.set(KEY, { current: build([recent(1)], today()), previous: yesterday });
    answerWith([page([recent(1), recent(2)], 2, false)]);
    await main(output, ['--publish']);
    expect((await stored())?.previous).toEqual(yesterday);
  });

  it('publishes an unchanged snapshot again, with the new date', async () => {
    await hold(build([recent(1)], untilFor(undefined, new Date(Date.now() - 86_400_000))));
    answerWith([page([recent(1)], 1, false)]);
    await main(output, ['--publish']);
    expect((await stored())?.current.until).toBe(today());
  });

  const unread = (number: number) => ({
    ...recent(number),
    lastCommit: { nodes: [{ commit: { statusCheckRollup: null } }] },
  });

  it.each([
    [
      'a check state comes back null where checks were counted',
      async () => {
        await hold(build([recent(1)], today()));
        answerWith([page([unread(1)], 1, false)]);
      },
    ],
    [
      'one repository stops reading its checks while another still does',
      async () => {
        const elsewhere = { ...recent(2), ...inRepo('acme/widgets') };
        await hold(build([recent(1), elsewhere], today()));
        const blind = { ...unread(2), ...inRepo('acme/widgets') };
        answerWith([page([recent(1), blind], 2, false)]);
      },
    ],
    [
      'a check state is null on the first run, against the committed file',
      async () => {
        writeFileSync(output, renderCityFile(build([recent(1)], today())));
        answerWith([page([unread(1)], 1, false)]);
      },
    ],
    [
      'the answer is partial and carries an error',
      async () => {
        const forbidden = { type: 'FORBIDDEN', message: 'Resource not accessible by integration' };
        answerWith([{ ...page([unread(1)], 1, false), errors: [forbidden] }]);
      },
    ],
    [
      'the last commit of a record is missing',
      async () => answerWith([page([{ ...recent(1), lastCommit: { nodes: [] } }], 1, false)]),
    ],
  ])('keeps the last good snapshot when %s', async (_name, arrange) => {
    await arrange();
    const before = await stored();
    const write = vi.spyOn(store, 'set');
    await expect(main(output, ['--publish'])).rejects.toThrow('github city');
    expect(write).not.toHaveBeenCalled();
    expect(await stored()).toEqual(before);
  });

  it('publishes a lost check count when the run accepts it', async () => {
    await hold(build([recent(1)], today()));
    answerWith([page([unread(1)], 1, false)]);
    await main(output, ['--publish', '--accept-missing']);
    expect((await stored())?.current.checks).toEqual([0]);
  });

  it.each([
    ['a page is missing', async () => answerWith([page([recent(1)], 2, false)])],
    ['no record is found', async () => answerWith([page([], 0, false)])],
    [
      'the stored value cannot be read',
      async () => {
        vi.spyOn(store, 'get').mockRejectedValue(new Error('refused'));
        answerWith([page([recent(1)], 1, false)]);
      },
    ],
    [
      'a record is gone',
      async () => {
        await hold(build([recent(1), recent(2)], today()));
        answerWith([page([recent(1)], 1, false)]);
      },
    ],
  ])('writes nothing when %s', async (_name, arrange) => {
    await arrange();
    const write = vi.spyOn(store, 'set');
    await expect(main(output, ['--publish'])).rejects.toThrow('github city');
    expect(write).not.toHaveBeenCalled();
  });

  it.each([
    ['empty', null],
    ['invalid', { current: {}, previous: null }],
  ] as const)('guards merged records in the committed file when Redis is %s', async (_, before) => {
    if (before) await store.set(KEY, before);
    writeFileSync(output, renderCityFile(build([recent(1), recent(2)], today())));
    answerWith([page([recent(1)], 1, false)]);
    await expect(main(output, ['--publish'])).rejects.toThrow('1 merged records are gone');
    expect(await stored()).toEqual(before);

    await main(output, ['--publish', '--accept-missing']);
    expect(await stored()).toEqual({
      current: expect.objectContaining({ items: [expect.arrayContaining([1])] }),
      previous: null,
    });
  });

  it('publishes without the missing records when told to accept them', async () => {
    await hold(build([recent(1), recent(2)], today()));
    answerWith([page([recent(1)], 1, false)]);
    await main(output, ['--publish', '--accept-missing']);
    expect((await stored())?.previous).toBeNull();
  });

  it('fails when the value is not written', async () => {
    vi.stubEnv('EVAL_PUBLISH', '');
    answerWith([page([recent(1)], 1, false)]);
    await expect(main(output, ['--publish'])).rejects.toThrow('EVAL_PUBLISH is not set');
  });
});

describe('the output of a run that fails', { timeout: SPAWN_TIMEOUT_MS }, () => {
  const SENTINEL = 'quetzalsentinel';
  const ROOT = resolve(import.meta.dirname, '../..');
  const yesterday = () => new Date(Date.now() - 86_400_000).toISOString();
  const pull = node(1, { title: `feat: ${SENTINEL}`, mergedAt: yesterday() });
  const found = page([pull], 1, false);
  let folder: string;

  const script = (body: string) => {
    const gh = join(folder, 'gh');
    writeFileSync(gh, `#!/bin/sh\n${body}\n`);
    chmodSync(gh, 0o755);
  };
  const answer = (value: unknown) => `cat <<'JSON'\n${JSON.stringify(value)}\nJSON`;
  const broken = `echo ${SENTINEL}\necho ${SENTINEL} >&2\nexit 1`;

  async function run(value: unknown, refuseWrite = false): Promise<{ code: number; out: string }> {
    const server = createServer((request, response) => {
      let body = '';
      request.on('data', (chunk) => {
        body += chunk;
      });
      request.on('end', () => {
        const sent = JSON.parse(body) as unknown[];
        const many = Array.isArray(sent[0]);
        const commands = (many ? sent : [sent]) as string[][];
        const answers = commands.map(([name]) => {
          if (name?.toLowerCase() !== 'set') {
            const held = value && JSON.stringify(value);
            return { result: held };
          }
          return refuseWrite ? { error: 'ERR max request size exceeded' } : { result: 'OK' };
        });
        response.statusCode = !many && 'error' in (answers[0] ?? {}) ? 400 : 200;
        response.end(JSON.stringify(many ? answers : answers[0]));
      });
    });
    await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready));
    const { port } = server.address() as AddressInfo;
    const child = spawn(
      process.execPath,
      ['--import', 'tsx', 'scripts/codegen/generate-github-city.ts', '--publish'],
      {
        cwd: ROOT,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: {
          NODE_ENV: 'test',
          PATH: `${folder}${delimiter}${process.env.PATH}`,
          UPSTASH_REDIS_REST_URL: `http://127.0.0.1:${port}`,
          UPSTASH_REDIS_REST_TOKEN: 'x'.repeat(24),
          EVAL_PUBLISH: '1',
        },
      },
    );
    let out = '';
    child.stdout.on('data', (chunk) => {
      out += chunk;
    });
    child.stderr.on('data', (chunk) => {
      out += chunk;
    });
    const code = await new Promise<number>((done) =>
      child.on('close', (status) => done(status ?? 1)),
    );
    server.close();
    return { code, out };
  }

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'github-city-out-'));
  });

  afterEach(() => {
    rmSync(folder, { recursive: true });
  });

  it('holds nothing gh printed when a search fails after its first page', async () => {
    script(broken);
    const { code, out } = await run(null);
    expect(code).not.toBe(0);
    expect(out).toContain('gh failed with exit status 1');
    expect(out).not.toContain(SENTINEL);
  });

  it('holds no argument of the gh call that fails', async () => {
    const held = build(
      [node(2, { mergedAt: null, createdAt: yesterday(), ...inRepo(`acme/${SENTINEL}`) })],
      untilFor(undefined, new Date()),
    );
    const plain = page([node(1, { mergedAt: yesterday() })], 1, false);
    script(`case "$*" in\n*owner=*)\n${broken}\n;;\n*)\n${answer([plain])}\n;;\nesac`);
    const { code, out } = await run({ current: held, previous: null });
    expect(out).toContain('gh failed with exit status 1');
    expect(code).not.toBe(0);
    expect(out).not.toContain(SENTINEL);
  });

  it('keeps the Redis publisher credentials out of the GitHub process', async () => {
    script(
      `test -z "$UPSTASH_REDIS_REST_TOKEN$UPSTASH_REDIS_REST_URL" || exit 9\n${answer([found])}`,
    );
    const current = build([pull], untilFor(undefined, new Date()));
    const { code, out } = await run({ current, previous: null });
    expect(out).toContain('1 records');
    expect(code).toBe(0);
  });

  it('holds nothing of the value when the store refuses the write', async () => {
    script(answer([found]));
    const current = build([pull], untilFor(undefined, new Date()));
    const { code, out } = await run({ current, previous: null }, true);
    expect(code).not.toBe(0);
    expect(out).toContain('not published');
    expect(out.toLowerCase()).not.toContain(SENTINEL);
  });
});
