import { social } from '@/content/social';
import { env } from '@/lib/env';
import { GOOGLE_API_KEY_HEADER } from '@/lib/http/google-api';
import { HTTP_STATUS } from '@/lib/http/http-status';
import { ReadTimeoutError, SSR_REDIS_TIMEOUT_MS, withTimeout } from '@/lib/http/with-timeout';
import { log } from '@/lib/log/log';
import { getRedis } from '@/lib/redis/redis';
import { afterResponse } from '@/lib/server/after-response';
import { HOURS_PER_DAY, MS_PER_MINUTE, SECONDS_PER_HOUR } from '@/lib/time/time';

const SERVER_ERROR_STATUS_CEILING = 599;

class PsiHttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'PsiHttpError';
  }
}

class PsiMissingScoresError extends Error {
  constructor(missing: string[]) {
    super(`PSI answer has missing category scores: ${missing.join(', ')}`);
    this.name = 'PsiMissingScoresError';
  }
}

export type Strategy = 'desktop' | 'mobile';

export type LighthouseScores = {
  performance: number;
  accessibility: number;
  bestPractices: number;
  seo: number;
  fetchedAt: string;
  stale?: boolean;
};

type PsiMetricBreakdown = {
  fcp: number | null;
  lcp: number | null;
  tbt: number | null;
  cls: number | null;
  speedIndex: number | null;
  lcpElement: string | null;
  fetchedAt: string;
};

export type RefreshedScores = LighthouseScores & { metrics?: PsiMetricBreakdown };

type FetchedScores = { scores: LighthouseScores; metrics: PsiMetricBreakdown };

type PsiCategory = { score?: number | null };

type PsiCategories = {
  performance?: PsiCategory;
  accessibility?: PsiCategory;
  'best-practices'?: PsiCategory;
  seo?: PsiCategory;
};

type PsiPayload = { lighthouseResult?: { categories?: PsiCategories; audits?: unknown } };

const SCORES_UNAVAILABLE = '-';

export const LIGHTHOUSE_FALLBACK: LighthouseScores = {
  performance: 0,
  accessibility: 0,
  bestPractices: 0,
  seo: 0,
  fetchedAt: SCORES_UNAVAILABLE,
};

export const lighthouseScoresKey = (strategy: Strategy): string => `lh:scores:${strategy}`;
const LAST_GOOD_KEY = (strategy: Strategy) => `lh:scores:last-good:${strategy}`;
const METRICS_KEY = (strategy: Strategy) => `lh:metrics:${strategy}`;
const AUDIT_FCP = 'first-contentful-paint';
const AUDIT_LCP = 'largest-contentful-paint';
const AUDIT_TBT = 'total-blocking-time';
const AUDIT_CLS = 'cumulative-layout-shift';
const AUDIT_SPEED_INDEX = 'speed-index';
const AUDIT_LCP_BREAKDOWN = 'lcp-breakdown-insight';
const DETAILS_NODE_TYPE = 'node';
const SCORE_SCALE = 100;
const PSI_ERROR_BODY_MAX_CHARS = 500;
const PSI_RETRY_JITTER_MS = 500;
export const LIGHTHOUSE_TTL_S = 90_000;
const LAST_GOOD_MAX_AGE_DAYS = 7;
const LAST_GOOD_MAX_AGE_S = LAST_GOOD_MAX_AGE_DAYS * HOURS_PER_DAY * SECONDS_PER_HOUR;

export const PSI_REFRESH_TIMEOUT_MS = 45_000;
export const PSI_REQUEST_TIMEOUT_MS = 8_000;

export const PSI_STRATEGY_BUDGET_MS = 50_000;
const PSI_MIN_RETRY_BUDGET_MS = 8_000;
const PSI_RETRY_BACKOFF_MS = 500;
const PSI_MAX_ATTEMPTS = 2;

const NEGATIVE_CACHE_MS = MS_PER_MINUTE;
const LAST_GOOD_HEDGE_MS = 250;

const negativeCache = new Map<Strategy, { until: number; scores: LighthouseScores }>();

function isRetryablePsiError(err: unknown): boolean {
  if (err instanceof PsiMissingScoresError) return true;
  return (
    err instanceof PsiHttpError &&
    (err.status === HTTP_STATUS.tooManyRequests ||
      (err.status >= HTTP_STATUS.internalServerError && err.status <= SERVER_ERROR_STATUS_CEILING))
  );
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function writeLastGood(strategy: Strategy, scores: LighthouseScores): Promise<void> {
  try {
    await getRedis().set(LAST_GOOD_KEY(strategy), scores, { ex: LAST_GOOD_MAX_AGE_S });
  } catch (err) {
    log.error('Redis last-good set failed', { err, strategy });
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function auditNumber(audits: unknown, id: string): number | null {
  if (!isRecord(audits)) return null;
  const audit = audits[id];
  if (!isRecord(audit)) return null;
  const value = audit.numericValue;
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function lcpSelector(audits: unknown): string | null {
  if (!isRecord(audits)) return null;
  const audit = audits[AUDIT_LCP_BREAKDOWN];
  if (!isRecord(audit) || !isRecord(audit.details) || !Array.isArray(audit.details.items)) {
    return null;
  }
  const node = audit.details.items.find(
    (item): item is Record<string, unknown> => isRecord(item) && item.type === DETAILS_NODE_TYPE,
  );
  const selector = node?.selector;
  return typeof selector === 'string' && selector.length > 0 ? selector : null;
}

function parseMetrics(audits: unknown, fetchedAt: string): PsiMetricBreakdown {
  return {
    fcp: auditNumber(audits, AUDIT_FCP),
    lcp: auditNumber(audits, AUDIT_LCP),
    tbt: auditNumber(audits, AUDIT_TBT),
    cls: auditNumber(audits, AUDIT_CLS),
    speedIndex: auditNumber(audits, AUDIT_SPEED_INDEX),
    lcpElement: lcpSelector(audits),
    fetchedAt,
  };
}

async function writeMetrics(strategy: Strategy, metrics: PsiMetricBreakdown): Promise<void> {
  try {
    await getRedis().set(METRICS_KEY(strategy), metrics, { ex: LIGHTHOUSE_TTL_S });
  } catch (err) {
    log.error('Redis metrics set failed', { err, strategy });
  }
}

async function requestPsi(
  strategy: Strategy,
  timeoutMs: number,
  forceRefresh: boolean,
): Promise<PsiPayload> {
  const apiKey = env.PSI_API_KEY;
  if (!apiKey) throw new Error('PSI_API_KEY is not set');

  const psiUrl =
    'https://www.googleapis.com/pagespeedonline/v5/runPagespeed' +
    `?url=${encodeURIComponent(social.site)}` +
    `&strategy=${strategy}` +
    '&category=PERFORMANCE&category=ACCESSIBILITY&category=BEST_PRACTICES&category=SEO';

  const fetchCache: RequestInit = forceRefresh ? { cache: 'no-store' } : {};

  const res = await fetch(psiUrl, {
    ...fetchCache,
    signal: AbortSignal.timeout(timeoutMs),
    headers: { Referer: `${social.site}/`, [GOOGLE_API_KEY_HEADER]: apiKey },
  });
  if (!res.ok) {
    const body = await res
      .text()
      .then((text) => text.slice(0, PSI_ERROR_BODY_MAX_CHARS))
      .catch(() => '(unreadable)');
    throw new PsiHttpError(
      res.status,
      `PSI API returned ${res.status} for strategy=${strategy}: ${body}`,
    );
  }

  return (await res.json()) as PsiPayload;
}

function toScores(cats: PsiCategories, fetchedAt: string): LighthouseScores {
  const missing: string[] = [];
  const toPercent = (name: keyof PsiCategories): number => {
    const score = cats[name]?.score;
    if (typeof score === 'number') return Math.round(score * SCORE_SCALE);
    missing.push(name);
    return 0;
  };
  const scores = {
    performance: toPercent('performance'),
    accessibility: toPercent('accessibility'),
    bestPractices: toPercent('best-practices'),
    seo: toPercent('seo'),
    fetchedAt,
  };
  if (missing.length > 0) {
    throw new PsiMissingScoresError(missing);
  }
  return scores;
}

async function persistRefreshed(
  strategy: Strategy,
  { scores, metrics }: FetchedScores,
): Promise<void> {
  await getRedis()
    .set(lighthouseScoresKey(strategy), scores, { ex: LIGHTHOUSE_TTL_S })
    .catch((err) => {
      log.error('Redis cache set failed during refresh', { err, strategy });
      throw err;
    });
  await Promise.all([writeLastGood(strategy, scores), writeMetrics(strategy, metrics)]);
}

function persistAfterResponse(strategy: Strategy, { scores, metrics }: FetchedScores): void {
  afterResponse(async () => {
    await Promise.all([
      getRedis()
        .set(lighthouseScoresKey(strategy), scores, { ex: LIGHTHOUSE_TTL_S })
        .catch((err) => log.error('Redis cache set failed', { err })),
      writeLastGood(strategy, scores),
      writeMetrics(strategy, metrics),
    ]);
  });
}

async function fetchScoresOnce(
  strategy: Strategy,
  timeoutMs: number,
  forceRefresh: boolean,
): Promise<FetchedScores> {
  const data = await requestPsi(strategy, timeoutMs, forceRefresh);
  const fetchedAt = new Date().toISOString();
  const metrics = parseMetrics(data.lighthouseResult?.audits, fetchedAt);
  const scores = toScores(data.lighthouseResult?.categories ?? {}, fetchedAt);
  const fetched = { scores, metrics };

  if (forceRefresh) await persistRefreshed(strategy, fetched);
  else persistAfterResponse(strategy, fetched);

  return fetched;
}

async function fetchAndCache(strategy: Strategy, forceRefresh = false): Promise<FetchedScores> {
  if (!forceRefresh) {
    return fetchScoresOnce(strategy, PSI_REQUEST_TIMEOUT_MS, false);
  }
  const start = Date.now();
  for (let attempt = 1; ; attempt++) {
    const remaining = PSI_STRATEGY_BUDGET_MS - (Date.now() - start);
    const perAttempt = Math.min(PSI_REFRESH_TIMEOUT_MS, Math.max(0, remaining));
    try {
      return await fetchScoresOnce(strategy, perAttempt, true);
    } catch (err) {
      const budgetLeft = PSI_STRATEGY_BUDGET_MS - (Date.now() - start);
      if (
        attempt >= PSI_MAX_ATTEMPTS ||
        !isRetryablePsiError(err) ||
        budgetLeft < PSI_MIN_RETRY_BUDGET_MS
      ) {
        throw err;
      }
      await sleep(PSI_RETRY_BACKOFF_MS + Math.floor(Math.random() * PSI_RETRY_JITTER_MS));
    }
  }
}

async function readLastGood(
  strategy: Strategy,
  timeoutMs: number,
): Promise<LighthouseScores | null> {
  const stored = await withTimeout(
    () => getRedis().get<LighthouseScores>(LAST_GOOD_KEY(strategy)),
    timeoutMs,
  ).catch((err) => {
    log.error('Redis last-good GET failed', { err, strategy });
    return null;
  });
  return stored ? { ...stored, stale: true } : null;
}

export async function getScores(strategy: Strategy = 'desktop'): Promise<LighthouseScores> {
  const remembered = negativeCache.get(strategy);
  if (remembered && Date.now() < remembered.until) return remembered.scores;

  let lastGood: Promise<LighthouseScores | null> | undefined;
  const loadLastGood = (timeoutMs = SSR_REDIS_TIMEOUT_MS) => {
    lastGood ??= readLastGood(strategy, timeoutMs);
    return lastGood;
  };
  const hedge = setTimeout(async () => {
    await loadLastGood(SSR_REDIS_TIMEOUT_MS - LAST_GOOD_HEDGE_MS);
  }, LAST_GOOD_HEDGE_MS);
  const cached = await withTimeout(() =>
    getRedis().get<LighthouseScores>(lighthouseScoresKey(strategy)),
  )
    .catch((err) => {
      log.error('Redis cache GET failed', { err, strategy });
      return err instanceof ReadTimeoutError ? LIGHTHOUSE_FALLBACK : null;
    })
    .finally(() => clearTimeout(hedge));
  if (cached === LIGHTHOUSE_FALLBACK) return (await loadLastGood()) ?? LIGHTHOUSE_FALLBACK;
  if (cached) return cached;

  try {
    return (await fetchAndCache(strategy)).scores;
  } catch (err) {
    log.error('PSI fetch failed', { err, strategy });
    const scores = (await loadLastGood()) ?? LIGHTHOUSE_FALLBACK;
    negativeCache.set(strategy, { until: Date.now() + NEGATIVE_CACHE_MS, scores });
    return scores;
  }
}

export async function refreshScores(strategy: Strategy): Promise<RefreshedScores> {
  const { scores, metrics } = await fetchAndCache(strategy, true);
  negativeCache.delete(strategy);
  return { ...scores, metrics };
}
