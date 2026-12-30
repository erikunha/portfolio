import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { isolateFromRedis } from '@/evals/ask/publish-gate';
import { publishAggregate, readAggregate } from '@/evals/ask/redis-publish';
import { CITY_SNAPSHOT_KEY, windowStart } from '@/features/home/github/model/city-record';
import {
  type CityFile,
  type CityItem,
  type CityPull,
  type CitySnapshot,
  parseCitySnapshot,
} from '@/features/home/github/model/city-snapshot';
import { type Claim, withheldReason } from '@/scripts/lib/pull-title-rules';

const OWNER = 'erikunha';
const TIME_ZONE = 'America/Sao_Paulo';
const PUBLIC = 'PUBLIC';
const BOT_AUTHOR = 'Bot';
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_LENGTH = 'YYYY-MM'.length;
const DAY_LENGTH = 'YYYY-MM-DD'.length;
const OUTPUT = join(import.meta.dirname, '../../public/city.json');
const PUBLISH_FLAG = '--publish';
const ACCEPT_FLAG = '--accept-missing';
const NOT_FOUND = 'Could not resolve to a Repository';
const UNJUDGED = 'unjudged';
const OTHER_SCRIPT = /[^\P{L}\p{Script=Latin}]/u;
const SEARCH_LIMIT = 1000;
const BYTES_PER_KB = 1024;
const GZIP_LIMIT_KB = 20;
const RESPONSE_LIMIT_KB = 16_384;
const TITLE_DROP_STEP = 10;
const GZIP_LIMIT_BYTES = GZIP_LIMIT_KB * BYTES_PER_KB;
const RESPONSE_LIMIT_BYTES = RESPONSE_LIMIT_KB * BYTES_PER_KB;

const SEARCH_QUERY = `query($search: String!, $endCursor: String) {
  search(query: $search, type: ISSUE, first: 50, after: $endCursor) {
    issueCount
    pageInfo { hasNextPage endCursor }
    nodes {
      ... on PullRequest {
        number title createdAt mergedAt closedAt additions deletions changedFiles
        repository { nameWithOwner isPrivate visibility }
        author { login __typename }
        commits { totalCount }
        lastCommit: commits(last: 1) {
          nodes { commit { statusCheckRollup { contexts { totalCount } } } }
        }
      }
    }
  }
}`;

const REPOSITORY_QUERY = `query($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name, followRenames: true) {
    nameWithOwner isPrivate visibility
  }
}`;

type Visibility = { isPrivate: boolean; visibility: string };

export type PullNode = {
  number: number;
  title: string;
  createdAt: string;
  mergedAt: string | null;
  closedAt: string | null;
  additions: number;
  deletions: number;
  changedFiles: number;
  repository: Visibility & { nameWithOwner: string };
  author: { login: string; __typename: string } | null;
  commits: { totalCount: number };
  lastCommit: {
    nodes: { commit: { statusCheckRollup: { contexts: { totalCount: number } } | null } }[];
  };
};

type Page = {
  errors?: readonly unknown[];
  data?: {
    search?: {
      issueCount: number;
      pageInfo: { hasNextPage: boolean };
      nodes: PullNode[];
    };
  };
};

const CATEGORY_OF_TYPE: Readonly<Record<string, number>> = {
  feat: 0,
  fix: 1,
  ci: 2,
  test: 2,
  build: 2,
  docs: 4,
};
const UPKEEP = 3;
const TYPE_PREFIX = /^(\w+)(?:\([^)]*\))?!?:\s*/;

const SPACED_DASH = /\s+[\u2013\u2014]\s+|\u2014/g;
const RANGE_DASH = /\u2013/g;

const punctuated = (text: string): string =>
  text.replace(SPACED_DASH, ', ').replace(RANGE_DASH, '-');

function judged(text: string, claims?: readonly Claim[]): string | null {
  if (OTHER_SCRIPT.test(text)) return UNJUDGED;
  try {
    return withheldReason(text, claims);
  } catch {
    return UNJUDGED;
  }
}

export function publishedTitle(
  raw: string,
  claims?: readonly Claim[],
): { title: string | null; reason: string | null } {
  const subject = punctuated(raw.replace(TYPE_PREFIX, '').trim());
  const title = subject.charAt(0).toUpperCase() + subject.slice(1);
  const reason = judged(title, claims);
  if (reason) return { title: null, reason };
  return { title: title || null, reason: null };
}

const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE });

export const dayOf = (instant: string | Date): string => dayFormat.format(new Date(instant));

export function untilFor(asked: string | undefined, now: Date): string {
  const yesterday = shifted(dayOf(now), 0, -1);
  if (!asked) return yesterday;
  if (!DAY.test(asked) || Number.isNaN(Date.parse(asked)) || asked > yesterday) {
    throw new Error(`github city: ${asked} is not a day up to yesterday, ${yesterday}`);
  }
  return asked;
}

const shifted = (day: string, months: number, days: number): string => {
  const date = new Date(day);
  date.setUTCMonth(date.getUTCMonth() + months, date.getUTCDate() + days);
  return date.toISOString().slice(0, DAY_LENGTH);
};

export function searchesFor(until: string): string[] {
  const base = `author:${OWNER} is:pr is:public`;
  const last = shifted(until, 0, 1);
  const merged: string[] = [];
  let from = shifted(windowStart(until), 0, -1);
  while (from <= last) {
    const next = shifted(`${from.slice(0, MONTH_LENGTH)}-01`, 1, 0);
    const to = shifted(next, 0, -1);
    const [end] = [to, last].sort();
    merged.push(`${base} is:merged merged:${from}..${end}`);
    from = next;
  }
  return [...merged, `${base} is:open`];
}

const nameOf = (nameWithOwner: string): string => {
  const [owner, name] = nameWithOwner.split('/');
  return owner === OWNER && name ? name : nameWithOwner;
};

const keyOfNode = (node: PullNode): string => `${node.repository.nameWithOwner}#${node.number}`;

export function searchNodes(pages: readonly Page[]): PullNode[] {
  if (pages.some((page) => page.errors?.length)) {
    throw new Error('github city: the answer is partial and carries errors');
  }
  const lists = pages.map((page) => page.data?.search);
  const last = lists.at(-1);
  if (!last || last.pageInfo.hasNextPage) throw new Error('github city: a page is missing');
  const nodes = lists.flatMap((list) => {
    if (!list) throw new Error('github city: a page is missing');
    return list.nodes;
  });
  if (last.issueCount >= SEARCH_LIMIT) {
    throw new Error(`github city: ${last.issueCount} results, a search returns ${SEARCH_LIMIT}`);
  }
  const received = new Set(nodes.map(keyOfNode)).size;
  if (received < last.issueCount) {
    throw new Error(`github city: a page is missing, got ${received} of ${last.issueCount}`);
  }
  return nodes;
}

const isPublic = (repository: Visibility | null | undefined): boolean =>
  repository?.isPrivate === false && repository.visibility === PUBLIC;

type Standing = { day: string; open: boolean };

function standingOf(node: PullNode, until: string): Standing | null {
  if (!isPublic(node.repository)) return null;
  if (node.author?.login !== OWNER || node.author.__typename === BOT_AUTHOR) return null;
  const merged = node.mergedAt ? dayOf(node.mergedAt) : null;
  if (merged !== null && merged <= until) {
    return merged >= windowStart(until) ? { day: merged, open: false } : null;
  }
  const created = dayOf(node.createdAt);
  const stillOpen = node.closedAt === null || dayOf(node.closedAt) > until;
  return created <= until && stillOpen ? { day: created, open: true } : null;
}

export type Collected = { file: CityFile; hidden: Record<string, number> };

function checksOf({ lastCommit }: PullNode): number {
  const head = lastCommit.nodes[0];
  if (!head) throw new Error('github city: the last commit of a record is missing');
  return head.commit.statusCheckRollup?.contexts.totalCount ?? 0;
}

function lineCount(value: number): number {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error('github city: line counts must be nonnegative safe integers');
  }
  return value;
}

export function buildCityFile(nodes: readonly PullNode[], until: string): Collected {
  const hidden: Record<string, number> = {};
  const count = (reason: string) => {
    hidden[reason] = (hidden[reason] ?? 0) + 1;
  };
  const unique = new Map<string, PullNode>();
  for (const node of nodes) {
    if (!unique.get(keyOfNode(node))?.mergedAt) unique.set(keyOfNode(node), node);
  }
  const records = [...unique.values()].flatMap((node) => {
    const standing = standingOf(node, until);
    if (!standing) return [];
    const repo = nameOf(node.repository.nameWithOwner);
    const unnamed = judged(repo);
    if (unnamed) {
      count(`repository: ${unnamed}`);
      return [];
    }
    const { title, reason } = publishedTitle(node.title);
    if (reason) count(reason);
    return [{ node, repo, title, ...standing }];
  });
  records.sort(
    (a, b) =>
      Number(a.open) - Number(b.open) ||
      a.day.localeCompare(b.day) ||
      a.repo.localeCompare(b.repo) ||
      a.node.number - b.node.number,
  );
  const repos = [...new Set(records.map(({ repo }) => repo))].sort((a, b) => a.localeCompare(b));
  const items = records.map(({ node, repo, title, day, open }): CityItem => {
    const type = TYPE_PREFIX.exec(node.title)?.[1] ?? '';
    const additions = lineCount(node.additions);
    const deletions = lineCount(node.deletions);
    return [
      node.number,
      lineCount(additions + deletions),
      node.commits.totalCount,
      day,
      CATEGORY_OF_TYPE[type] ?? UPKEEP,
      title,
      open ? 1 : 0,
      repos.indexOf(repo),
      node.changedFiles,
    ];
  });
  const merged = records.filter(({ open }) => !open);
  const additions = lineCount(merged.reduce((total, { node }) => total + node.additions, 0));
  const run = merged.map(({ node, repo }) => ({ repo, checks: checksOf(node) }));
  const checks = repos.map((name) =>
    run.reduce((total, one) => (one.repo === name ? total + one.checks : total), 0),
  );
  return { file: { since: windowStart(until), until, repos, checks, additions, items }, hidden };
}

const serialize = ({ since, until, repos, checks, additions, items }: CityFile): string => {
  const added = additions === undefined ? '' : `  "additions": ${additions},\n`;
  return `{\n  "since": ${JSON.stringify(since)},\n  "until": ${JSON.stringify(until)},\n  "repos": ${JSON.stringify(repos)},\n  "checks": ${JSON.stringify(checks)},\n${added}  "items": [\n${items
    .map((item) => `    ${JSON.stringify(item)}`)
    .join(',\n')}\n  ]\n}\n`;
};

const untitled = ([
  number,
  size,
  commits,
  day,
  category,
  ,
  open,
  repo,
  files,
]: CityItem): CityItem => [number, size, commits, day, category, null, open, repo, files];

function fitted({ items, ...frame }: CityFile): {
  file: CityFile;
  text: string;
  bytes: number;
} {
  const merged = items.filter((item) => !item[6]).length;
  for (let oldest = 0; ; oldest += TITLE_DROP_STEP) {
    const dropped = Math.min(oldest, merged);
    const kept = items.map((item, index) => (index < dropped ? untitled(item) : item));
    const file = { ...frame, items: kept };
    const text = serialize(file);
    const bytes = gzipSync(text).byteLength;
    if (bytes < GZIP_LIMIT_BYTES || dropped === merged) return { file, text, bytes };
  }
}

const keyOf = ({ repo, number }: CityPull): string => `${repo}#${number}`;

export function renderCityFile(next: CityFile): string {
  parseCitySnapshot(next);
  const { text, bytes } = fitted(next);
  if (bytes >= GZIP_LIMIT_BYTES) {
    throw new Error(`github city: ${bytes} bytes gzip, the limit is ${GZIP_LIMIT_BYTES}`);
  }
  return text;
}

export type CurrentName = (repo: string) => string | null;

function goneRepos(
  previous: CitySnapshot,
  next: CitySnapshot,
  nameNow: CurrentName,
): Map<string, string | null> {
  const listed = new Set(next.pulls.map(({ repo }) => repo));
  const absent = new Set(
    previous.pulls.map(({ repo }) => repo).filter((repo) => !listed.has(repo)),
  );
  return new Map(
    [...absent].map((repo) => {
      const name = judged(repo) ? null : nameNow(repo);
      return [repo, name && !judged(name) ? name : null];
    }),
  );
}

const renamedOrHidden = (gone: ReadonlyMap<string, string | null>): string[] =>
  [...gone].filter(([repo, name]) => name !== repo).map(([repo]) => repo);

export function departedRepos(
  previous: CitySnapshot | null,
  next: CitySnapshot,
  nameNow: CurrentName,
): string[] {
  if (!previous) return [];
  const since = windowStart(next.until);
  const kept = new Set(next.pulls.map(keyOf));
  const listed = new Set(next.pulls.map(({ repo }) => repo));
  const gone = goneRepos(previous, next, nameNow);
  const lost = previous.pulls.filter(
    (pull) =>
      !pull.open &&
      pull.day >= since &&
      pull.day <= next.until &&
      !kept.has(keyOf({ ...pull, repo: gone.get(pull.repo) ?? pull.repo })) &&
      (listed.has(pull.repo) || Boolean(gone.get(pull.repo))),
  );
  if (lost.length > 0) {
    throw new Error(`github city: ${lost.length} merged records are gone`);
  }
  return renamedOrHidden(gone);
}

function refuseLostChecks(previous: CitySnapshot, next: CitySnapshot): void {
  const known = new Set(previous.pulls.filter((pull) => !pull.open).map(keyOf));
  const lost = Object.entries(previous.checks).filter(
    ([repo, run]) =>
      run > 0 &&
      !next.checks[repo] &&
      next.pulls.some((pull) => !pull.open && pull.repo === repo && known.has(keyOf(pull))),
  );
  if (lost.length > 0) {
    throw new Error(`github city: the checks of ${lost.length} repositories are not readable`);
  }
}

const committed = (path: string): CitySnapshot | null =>
  existsSync(path) ? parseCitySnapshot(JSON.parse(readFileSync(path, 'utf8'))) : null;

function ghFailure(error: unknown): Error {
  const { status, stderr } = error as { status?: number | null; stderr?: unknown };
  const failure = new Error(`github city: gh failed with exit status ${status ?? 'unknown'}`);
  return Object.assign(failure, { notFound: String(stderr ?? '').includes(NOT_FOUND) });
}

function ask(query: string, variables: Readonly<Record<string, string>>): unknown {
  const fields = Object.entries(variables).flatMap(([name, value]) => ['-f', `${name}=${value}`]);
  const env = { ...process.env };
  isolateFromRedis(env);
  try {
    const answer = execFileSync(
      'gh',
      ['api', 'graphql', '--paginate', '--slurp', '-f', `query=${query}`, ...fields],
      { env, encoding: 'utf8', maxBuffer: RESPONSE_LIMIT_BYTES, stdio: ['ignore', 'pipe', 'pipe'] },
    );
    return JSON.parse(answer);
  } catch (error) {
    throw ghFailure(error);
  }
}

type Found = Visibility & { nameWithOwner: string };

function currentName(repo: string): string | null {
  const [owner, name] = repo.includes('/') ? repo.split('/') : [OWNER, repo];
  try {
    const [page] = ask(REPOSITORY_QUERY, { owner: owner ?? '', name: name ?? '' }) as {
      data?: { repository?: Found | null };
    }[];
    const found = page?.data?.repository;
    return found && isPublic(found) ? nameOf(found.nameWithOwner) : null;
  } catch (error) {
    if ((error as { notFound?: boolean }).notFound) return null;
    throw error;
  }
}

function collect(until: string): Collected {
  return buildCityFile(
    searchesFor(until).flatMap((search) => searchNodes(ask(SEARCH_QUERY, { search }) as Page[])),
    until,
  );
}

function report({ until, repos, items }: CityFile, hidden: Record<string, number>, text: string) {
  console.log(
    `github city: until ${until}, ${repos.length} repositories, ${items.length} records, ${items.filter((item) => item[6]).length} open, ${Buffer.byteLength(text)} bytes, ${gzipSync(text).byteLength} gzip, hidden ${JSON.stringify(hidden)}`,
  );
}

type Held = { current: CityFile; previous: CityFile | null };

function readable(file: unknown): CityFile | null {
  try {
    parseCitySnapshot(file);
    return file as CityFile;
  } catch {
    return null;
  }
}

async function stored(): Promise<Held | null> {
  const read = await readAggregate(CITY_SNAPSHOT_KEY);
  if ('error' in read) throw new Error(`github city: the stored snapshot is unread, ${read.error}`);
  const value = read.value as { current?: unknown; previous?: unknown } | null;
  if (!value?.current) return null;
  const current = readable(value.current);
  if (current) return { current, previous: readable(value.previous) };
  console.log('github city: the stored snapshot is not valid and is replaced');
  return null;
}

function dayBefore(held: Held, next: CityFile): CityFile | null {
  const candidate = held.current.until === next.until ? held.previous : held.current;
  const departed = departedRepos(
    parseCitySnapshot(held.current),
    parseCitySnapshot(next),
    currentName,
  );
  if (departed.length > 0 || !candidate) return null;
  const prior = parseCitySnapshot(candidate);
  if (candidate.repos.some((name) => judged(name))) return null;
  if (prior.pulls.some(({ title }) => title !== null && judged(title))) return null;
  const gone = goneRepos(prior, parseCitySnapshot(next), currentName);
  return renamedOrHidden(gone).length > 0 ? null : candidate;
}

async function publish(output: string, until: string, accept: boolean): Promise<void> {
  const held = await stored();
  const { file, hidden } = collect(until);
  if (file.items.length === 0) throw new Error('github city: no record found');
  const text = renderCityFile(file);
  const current = JSON.parse(text) as CityFile;
  const known = held ? parseCitySnapshot(held.current) : committed(output);
  if (!accept && known) {
    const next = parseCitySnapshot(current);
    refuseLostChecks(known, next);
    if (!held) departedRepos(known, next, currentName);
  }
  const result = await publishAggregate(CITY_SNAPSHOT_KEY, {
    current,
    previous: accept || !held ? null : dayBefore(held, current),
  });
  if (!result.published) {
    throw new Error(`github city: not published, ${result.error ?? result.skipped}`);
  }
  report(file, hidden, text);
}

export async function main(
  output: string = OUTPUT,
  args: readonly string[] = process.argv.slice(2),
): Promise<void> {
  const until = untilFor(
    args.find((arg) => arg && !arg.startsWith('--')),
    new Date(),
  );
  const accept = args.includes(ACCEPT_FLAG);
  if (args.includes(PUBLISH_FLAG)) return publish(output, until, accept);
  const { file, hidden } = collect(until);
  const text = renderCityFile(file);
  const before = accept ? null : committed(output);
  if (before) {
    const next = parseCitySnapshot(file);
    refuseLostChecks(before, next);
    departedRepos(before, next, currentName);
  }
  writeFileSync(output, text);
  report(file, hidden, text);
}

if (import.meta.main) await main();
