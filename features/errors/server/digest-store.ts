import 'server-only';
import { getRedis } from '@/lib/redis/redis';
import { HOURS_PER_DAY, SECONDS_PER_HOUR } from '@/lib/time/time';
import { messageOf } from './digest-format';
import { type ErrorSource, errorCapKey } from './error-store';

const ERR_KEY_PREFIX = 'err';
const ERR_COUNT_KEY_PREFIX = 'errn';
const ERR_LATEST_KEY_PREFIX = 'errlast';
const ERR_UNTAGGED_KEY_PREFIX = 'erruntag';
const ERR_SEEN_KEY_PREFIX = 'errseen';
const ERR_DAY_INDEX_KEY_PREFIX = 'errday';
const KEY_SEPARATOR = ':';
const RELEASE_INDEX = 1;
const FINGERPRINT_INDEX = 3;
const KEY_PARTS = 4;
const INDEX_PAGE_SIZE = 200;
const INDEX_DONE_CURSOR = '0';
const INDEX_MEMBER_PARTS = 2;
const CAPPED_SOURCE_ORDER: readonly ErrorSource[] = ['client', 'server'];
const MGET_CHUNK_SIZE = 100;
const SEEN_TTL_DAYS = 30;
const SEEN_TTL_S = SEEN_TTL_DAYS * HOURS_PER_DAY * SECONDS_PER_HOUR;

export const MAX_INDEX_PAGES = 50;

export interface FingerprintTotal {
  fingerprint: string;
  message: string;
  count: number;
  releases: Set<string>;
  isNew: boolean;
  tagged: boolean;
}

export interface DigestDay {
  totals: FingerprintTotal[];
  truncated: boolean;
  cappedSources: ErrorSource[];
}

interface DayIndex {
  keys: string[];
  truncated: boolean;
}

interface ReportSample {
  release: string;
  fingerprint: string;
  record: unknown;
  repeats: unknown;
  latest: unknown;
  untagged: unknown;
}

function chunked<T>(items: readonly T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let start = 0; start < items.length; start += size) {
    chunks.push(items.slice(start, start + size));
  }
  return chunks;
}

async function readAll(keys: readonly string[]): Promise<unknown[]> {
  const redis = getRedis();
  const values: unknown[] = [];
  for (const chunk of chunked(keys, MGET_CHUNK_SIZE)) {
    values.push(...(await redis.mget<unknown[]>(...chunk)));
  }
  return values;
}

function isAbsent(value: unknown): boolean {
  return value === null || value === undefined;
}

function recordKeyOfMember(day: string, member: unknown): string | undefined {
  if (typeof member !== 'string') return undefined;
  const parts = member.split(KEY_SEPARATOR);
  if (parts.length !== INDEX_MEMBER_PARTS || parts.some((part) => part === '')) return undefined;
  const [release, fingerprint] = parts;
  return [ERR_KEY_PREFIX, release, day, fingerprint].join(KEY_SEPARATOR);
}

async function readDayIndex(day: string): Promise<DayIndex> {
  const redis = getRedis();
  const indexKey = `${ERR_DAY_INDEX_KEY_PREFIX}${KEY_SEPARATOR}${day}`;
  const keys: string[] = [];
  let cursor = INDEX_DONE_CURSOR;
  for (let page = 0; page < MAX_INDEX_PAGES; page += 1) {
    const [next, batch] = await redis.sscan(indexKey, cursor, { count: INDEX_PAGE_SIZE });
    for (const member of batch) {
      const key = recordKeyOfMember(day, member);
      if (key) keys.push(key);
    }
    cursor = String(next);
    if (cursor === INDEX_DONE_CURSOR) break;
  }
  return { keys, truncated: cursor !== INDEX_DONE_CURSOR };
}

function isTagged(record: unknown): boolean {
  if (typeof record === 'string') {
    try {
      return isTagged(JSON.parse(record));
    } catch {
      return false;
    }
  }
  return (
    typeof record === 'object' &&
    record !== null &&
    'origin' in record &&
    typeof record.origin === 'string'
  );
}

function repeatsOf(value: unknown): number {
  const repeats = Number(value);
  return Number.isFinite(repeats) && repeats > 0 ? repeats : 0;
}

function readSiblings(partsList: readonly string[][], prefix: string): Promise<unknown[]> {
  return readAll(
    partsList.map((parts) => [prefix, ...parts.slice(RELEASE_INDEX)].join(KEY_SEPARATOR)),
  );
}

async function readSamples(keys: readonly string[]): Promise<ReportSample[]> {
  const parsed = keys
    .map((key) => ({ key, parts: key.split(KEY_SEPARATOR) }))
    .filter(({ parts }) => parts.length === KEY_PARTS);
  const partsList = parsed.map(({ parts }) => parts);
  const records = await readAll(parsed.map(({ key }) => key));
  const counters = await readSiblings(partsList, ERR_COUNT_KEY_PREFIX);
  const latest = await readSiblings(partsList, ERR_LATEST_KEY_PREFIX);
  const untagged = await readSiblings(partsList, ERR_UNTAGGED_KEY_PREFIX);
  return partsList.map((parts, index) => ({
    release: parts[RELEASE_INDEX] ?? '',
    fingerprint: parts[FINGERPRINT_INDEX] ?? '',
    record: records[index],
    repeats: counters[index],
    latest: latest[index],
    untagged: untagged[index],
  }));
}

function sumByFingerprint(samples: readonly ReportSample[]): FingerprintTotal[] {
  const totals = new Map<string, FingerprintTotal>();
  for (const { release, fingerprint, record, repeats, latest, untagged } of samples) {
    const total = totals.get(fingerprint) ?? {
      fingerprint,
      message: messageOf(latest ?? record),
      count: 0,
      releases: new Set<string>(),
      isNew: false,
      tagged: true,
    };
    const sampleTagged = isTagged(record) && isTagged(latest ?? record) && isAbsent(untagged);
    total.tagged = total.tagged && sampleTagged;
    total.count += 1 + repeatsOf(repeats);
    total.releases.add(release);
    totals.set(fingerprint, total);
  }
  return [...totals.values()];
}

const seenKeyOf = (fingerprint: string): string =>
  `${ERR_SEEN_KEY_PREFIX}${KEY_SEPARATOR}${fingerprint}`;

async function totalsByFingerprint(keys: readonly string[]): Promise<FingerprintTotal[]> {
  const list = sumByFingerprint(await readSamples(keys));
  const seen = await readAll(list.map(({ fingerprint }) => seenKeyOf(fingerprint)));
  list.forEach((total, index) => {
    total.isNew = isAbsent(seen[index]);
  });
  return list;
}

async function readCappedSources(day: string): Promise<ErrorSource[]> {
  const counts = await readAll(CAPPED_SOURCE_ORDER.map((source) => errorCapKey(source, day)));
  return CAPPED_SOURCE_ORDER.filter((_, index) => !isAbsent(counts[index]));
}

export async function readDigestDay(day: string): Promise<DigestDay> {
  const indexed = await readDayIndex(day);
  const totals = await totalsByFingerprint(indexed.keys);
  const cappedSources = await readCappedSources(day);
  return { totals, truncated: indexed.truncated, cappedSources };
}

export async function markSeen(totals: readonly FingerprintTotal[], day: string): Promise<void> {
  const pipe = getRedis().pipeline();
  for (const { fingerprint, tagged } of totals) {
    if (tagged) continue;
    pipe.set(seenKeyOf(fingerprint), day, { ex: SEEN_TTL_S });
  }
  await pipe.exec();
}
