import { isMain } from '../lib/is-main.ts';

export const INDEXNOW_KEY = 'b0fc20498b39f01ee4f87967b9bad487';
export const INDEXNOW_HOST = 'www.erikunha.dev';
export const INDEXNOW_ENDPOINT = 'https://api.indexnow.org/indexnow';
export const RECENT_DAYS = 7;

const SITE_ORIGIN = `https://${INDEXNOW_HOST}`;
export const KEY_LOCATION = `${SITE_ORIGIN}/${INDEXNOW_KEY}.txt`;
export const SITEMAP_URL = `${SITE_ORIGIN}/sitemap.xml`;

const REQUEST_TIMEOUT_MS = 15_000;
const MS_PER_DAY = 86_400_000;
const STATUS_OK = 200;
const STATUS_ACCEPTED = 202;
const JSON_CONTENT_TYPE = 'application/json; charset=utf-8';
const URL_BLOCK = /<url>([\s\S]*?)<\/url>/g;
const LOC = /<loc>([^<]+)<\/loc>/;
const LASTMOD = /<lastmod>([^<]+)<\/lastmod>/;
const WARNING = '::warning::IndexNow: ';

export interface SitemapEntry {
  url: string;
  lastModified: string | undefined;
}

export interface IndexNowPayload {
  host: string;
  key: string;
  keyLocation: string;
  urlList: string[];
}

export type PingResult =
  | { outcome: 'submitted'; status: number; count: number }
  | { outcome: 'skipped'; reason: string }
  | { outcome: 'failed'; status?: number; reason: string };

export interface PingOptions {
  fetchImpl: typeof fetch;
  now: Date;
  log: (line: string) => void;
}

export function parseSitemap(xml: string): SitemapEntry[] {
  return [...xml.matchAll(URL_BLOCK)].flatMap((block) => {
    const body = block[1] ?? '';
    const url = LOC.exec(body)?.[1]?.trim();
    return url === undefined ? [] : [{ url, lastModified: LASTMOD.exec(body)?.[1]?.trim() }];
  });
}

function startOfUtcDay(date: Date): number {
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

export function selectUrls(
  entries: readonly SitemapEntry[],
  now: Date,
  recentDays: number = RECENT_DAYS,
): string[] {
  const cutoff = startOfUtcDay(now) - recentDays * MS_PER_DAY;
  return entries
    .filter(({ url }) => url === SITE_ORIGIN || url.startsWith(`${SITE_ORIGIN}/`))
    .filter(({ lastModified }) => {
      const changed = lastModified === undefined ? Number.NaN : Date.parse(lastModified);
      return Number.isNaN(changed) || changed >= cutoff;
    })
    .map(({ url }) => url);
}

export function buildPayload(urls: readonly string[]): IndexNowPayload {
  return {
    host: INDEXNOW_HOST,
    key: INDEXNOW_KEY,
    keyLocation: KEY_LOCATION,
    urlList: [...urls],
  };
}

function failed(log: PingOptions['log'], reason: string, status?: number): PingResult {
  log(`${WARNING}${reason}`);
  return status === undefined
    ? { outcome: 'failed', reason }
    : { outcome: 'failed', status, reason };
}

async function keyIsLive({ fetchImpl }: PingOptions): Promise<boolean> {
  const reply = await fetchImpl(KEY_LOCATION, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  return reply.status === STATUS_OK && (await reply.text()).trim() === INDEXNOW_KEY;
}

export async function ping(options: PingOptions): Promise<PingResult> {
  const { fetchImpl, now, log } = options;
  try {
    if (!(await keyIsLive(options))) {
      log(`${WARNING}key file at ${KEY_LOCATION} is not live, nothing submitted`);
      return { outcome: 'skipped', reason: 'key file not live' };
    }
    const sitemap = await fetchImpl(SITEMAP_URL, {
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (sitemap.status !== STATUS_OK) {
      return failed(log, `sitemap answered ${sitemap.status}`, sitemap.status);
    }
    const urls = selectUrls(parseSitemap(await sitemap.text()), now);
    if (urls.length === 0) {
      log('IndexNow: no sitemap URL changed in the recent window, nothing submitted');
      return { outcome: 'skipped', reason: 'no recent change' };
    }
    const reply = await fetchImpl(INDEXNOW_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': JSON_CONTENT_TYPE },
      body: JSON.stringify(buildPayload(urls)),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (reply.status !== STATUS_OK && reply.status !== STATUS_ACCEPTED) {
      return failed(log, `endpoint answered ${reply.status}`, reply.status);
    }
    log(`IndexNow: ${urls.length} URL(s) submitted, HTTP ${reply.status}`);
    return { outcome: 'submitted', status: reply.status, count: urls.length };
  } catch (error) {
    return failed(log, error instanceof Error ? error.message : String(error));
  }
}

if (isMain(import.meta.url)) {
  await ping({ fetchImpl: fetch, now: new Date(), log: console.log });
}
