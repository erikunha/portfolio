export const CITY_CATEGORIES = ['feature', 'fix', 'pipeline', 'upkeep', 'docs'] as const;

export type CityCategory = (typeof CITY_CATEGORIES)[number];

export type CityItem = [
  number: number,
  size: number,
  commits: number,
  day: string,
  category: number,
  title: string | null,
  open: 0 | 1,
  repo: number,
  files: number,
];

export type CityFile = {
  additions?: number;
  since: string;
  until: string;
  repos: string[];
  checks: number[];
  items: CityItem[];
};

export type CityPull = {
  repo: string;
  number: number;
  size: number;
  files: number;
  commits: number;
  day: string;
  category: CityCategory;
  title: string | null;
  open: boolean;
};

export type CitySnapshot = {
  additions?: number;
  until: string;
  pulls: CityPull[];
  checks: Readonly<Record<string, number>>;
};

export const CITY_SNAPSHOT_KEY = 'city:snapshot';
const MONTHS_PER_YEAR = 12;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const DAY_LENGTH = 'YYYY-MM-DD'.length;
const YEAR_LENGTH = 'YYYY'.length;
const MONTH_AT = 'YYYY-'.length;
const MONTH_END = 'YYYY-MM'.length;

const calendarOf = (day: string) => {
  const date = new Date(day);
  return { year: date.getUTCFullYear(), month: date.getUTCMonth(), day: date.getUTCDate() };
};

const monthNumber = (day: string): number =>
  Number(day.slice(0, YEAR_LENGTH)) * MONTHS_PER_YEAR + Number(day.slice(MONTH_AT, MONTH_END));

export const monthsBetween = (from: string, to: string): number =>
  monthNumber(to) - monthNumber(from);

export function windowStart(until: string): string {
  const { year, month, day } = calendarOf(until);
  const before = year - 1;
  const last = new Date(Date.UTC(before, month + 1, 0)).getUTCDate();
  const dayAfter = Math.min(day, last) + 1;
  return new Date(Date.UTC(before, month, dayAfter)).toISOString().slice(0, DAY_LENGTH);
}

export const pullOf = (
  [number, size, commits, day, category, title, open, repo, files]: CityItem,
  repos: readonly string[],
): CityPull => ({
  repo: repos[repo] ?? '',
  number,
  size,
  files,
  commits,
  day,
  category: CITY_CATEGORIES[category] as CityCategory,
  title,
  open: open === 1,
});

export function isDay(value: unknown): value is string {
  if (typeof value !== 'string' || !DAY.test(value)) return false;
  const parsed = new Date(value);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, DAY_LENGTH) === value;
}

function dated(day: string): string {
  if (!isDay(day)) throw new Error('city data: a day is unreadable');
  return day;
}

export const checksByRepo = (repos: readonly string[], checks: readonly number[]) =>
  Object.fromEntries(repos.map((repo, index) => [repo, checks[index] ?? 0]));

export const checksRun = ({ checks }: CitySnapshot): number =>
  Object.values(checks).reduce((total, run) => total + run, 0);

export function readCity({ until, repos, checks, items, additions }: CityFile): CitySnapshot {
  const pulls = items.map((item) => pullOf(item, repos));
  for (const day of new Set(pulls.map((pull) => pull.day))) dated(day);
  return {
    until: dated(until),
    pulls,
    checks: checksByRepo(repos, checks),
    ...(additions === undefined ? {} : { additions }),
  };
}
