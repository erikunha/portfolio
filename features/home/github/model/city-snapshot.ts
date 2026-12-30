import {
  CITY_CATEGORIES,
  type CityItem,
  type CityPull,
  type CitySnapshot,
  checksByRepo,
  checksRun,
  isDay,
  monthsBetween,
  pullOf,
  windowStart,
} from './city-record';

export type { CityFile, CityItem, CityPull, CitySnapshot } from './city-record';

export type CityTotals = {
  merged: number;
  open: number;
  commits: number;
  checks: number;
  linesChanged: number;
  diff?: { additions: number; deletions: number };
  perMonth: CityMonth[];
};

type CityMonth = { month: string; merged: number; partial: 'start' | 'end' | null };

const COLUMNS = 9;
const MONTH_LENGTH = 'YYYY-MM'.length;
const FIRST_DAY = 1;

function refuse(what: string): never {
  throw new Error(`city snapshot: ${what}`);
}

function count(value: unknown, what: string): number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
    ? value
    : refuse(`${what} is not a whole number of zero or more`);
}

function day(value: unknown, what: string): string {
  return isDay(value) ? value : refuse(`${what} is not a YYYY-MM-DD day`);
}

function pull(item: unknown, index: number, repos: readonly string[]): CityPull {
  const at = `items[${index}]`;
  if (!Array.isArray(item) || item.length !== COLUMNS) {
    return refuse(`${at} is not a record of ${COLUMNS} values`);
  }
  const [number, size, commits, merged, category, title, open, repo, files] = item;
  if (title !== null && (typeof title !== 'string' || title === '')) {
    refuse(`${at} title is not a text or null`);
  }
  if (open !== 0 && open !== 1) refuse(`${at} open is not 0 or 1`);
  if (typeof repo !== 'number' || repos[repo] === undefined) refuse(`${at} repository is unknown`);
  const record: CityItem = [
    count(number, `${at} number`),
    count(size, `${at} size`),
    count(commits, `${at} commits`),
    day(merged, `${at} day`),
    typeof category === 'number' && CITY_CATEGORIES[category]
      ? category
      : refuse(`${at} category is unknown`),
    title as string | null,
    open as CityItem[6],
    repo as number,
    count(files, `${at} files`),
  ];
  return pullOf(record, repos);
}

const mergedSize = (pulls: CityPull[]) =>
  pulls.reduce((total, entry) => (entry.open ? total : total + entry.size), 0);

function checkedAdditions(value: unknown, linesChanged: number): number {
  const additions = count(value, 'additions');
  if (!Number.isSafeInteger(linesChanged)) refuse('additions require a safe merged size');
  if (additions > linesChanged) refuse('additions exceed the merged size');
  return additions;
}

export function parseCitySnapshot(input: unknown): CitySnapshot {
  if (typeof input !== 'object' || input === null) return refuse('not an object');
  const { since, until, repos, checks, items, additions, ...extra } = input as Record<
    string,
    unknown
  >;
  const stamp = day(until, 'until');
  const first = windowStart(stamp);
  if (since !== first) refuse('since is not the first day of the year to until');
  if (!(Array.isArray(repos) && repos.every((name) => typeof name === 'string' && name))) {
    return refuse('repos is not a list of names');
  }
  if (!(Array.isArray(checks) && checks.length === repos.length)) {
    return refuse('checks is not one total for each repository');
  }
  const run = checks.map((total, index) => count(total, `checks[${index}]`));
  if (!Array.isArray(items)) return refuse('items is not a list');
  if (Object.keys(extra).length) refuse('unexpected snapshot fields');
  const pulls = items.map((item, index) => {
    const entry = pull(item, index, repos as string[]);
    if (entry.day > stamp || (!entry.open && entry.day < first)) {
      refuse(`items[${index}] day is outside the snapshot`);
    }
    return entry;
  });
  return {
    until: stamp,
    pulls,
    checks: checksByRepo(repos as string[], run),
    ...(additions === undefined
      ? {}
      : { additions: checkedAdditions(additions, mergedSize(pulls)) }),
  };
}

const dayAfter = (from: string): Date => {
  const next = new Date(from);
  next.setUTCDate(next.getUTCDate() + 1);
  return next;
};

function monthsFrom(first: string, until: string): Omit<CityMonth, 'merged'>[] {
  const since = windowStart(until);
  const cutStart = new Date(since).getUTCDate() !== FIRST_DAY;
  const cutEnd = dayAfter(until).getUTCDate() !== FIRST_DAY;
  const length = monthsBetween(first, until) + 1;
  return Array.from({ length }, (_, index) => {
    const start = new Date(first);
    start.setUTCDate(FIRST_DAY);
    start.setUTCMonth(start.getUTCMonth() + index);
    const month = start.toISOString().slice(0, MONTH_LENGTH);
    if (cutStart && month === since.slice(0, MONTH_LENGTH)) return { month, partial: 'start' };
    return { month, partial: cutEnd && index === length - 1 ? 'end' : null };
  });
}

export function cityTotals(snapshot: CitySnapshot): CityTotals {
  const { until, pulls } = snapshot;
  const merged = pulls.filter((entry) => !entry.open);
  const linesChanged = mergedSize(pulls);
  const additions =
    snapshot.additions === undefined
      ? undefined
      : checkedAdditions(snapshot.additions, linesChanged);
  const months = merged.map((entry) => entry.day.slice(0, MONTH_LENGTH));
  const [first] = merged.map((entry) => entry.day).sort();
  return {
    merged: merged.length,
    open: pulls.length - merged.length,
    commits: merged.reduce((total, entry) => total + entry.commits, 0),
    checks: checksRun(snapshot),
    linesChanged,
    ...(additions === undefined
      ? {}
      : { diff: { additions, deletions: linesChanged - additions } }),
    perMonth: (first ? monthsFrom(first, until) : []).map(({ month, partial }) => ({
      month,
      merged: months.filter((entry) => entry === month).length,
      partial,
    })),
  };
}

export function latestMerged({ pulls }: CitySnapshot, limit: number): CityPull[] {
  return pulls
    .filter((entry) => !entry.open)
    .sort((a, b) => b.day.localeCompare(a.day) || b.number - a.number)
    .slice(0, limit);
}
