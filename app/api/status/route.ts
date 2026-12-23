import { connection, type NextRequest } from 'next/server';
import { countContactGiveUps } from '@/features/contact/server/outbox';
import { lighthouseScoresKey, type Strategy } from '@/features/measured/server/lighthouse-scores';
import { commitSha } from '@/lib/env-build';
import { HTTP_STATUS } from '@/lib/http/http-status';
import { log } from '@/lib/log/log';
import { getHealthzLimit } from '@/lib/rate-limit/rate-limit';
import { getRedis } from '@/lib/redis/redis';
import { jobStatuses, readJobRuns } from '@/lib/server/job-runs';
import { clientRateLimitKey } from '@/lib/server/rate-limit-key';
import { err } from '@/lib/server/route';
import { MS_PER_HOUR } from '@/lib/time/time';

const RETRY_AFTER_SECONDS = '60';
const PSI_LAST_RUN_KEY = 'meta:psi-last-run';
const PSI_STALE_HOURS = 25;
const PSI_STALE_MS = PSI_STALE_HOURS * MS_PER_HOUR;
const STATUS_CACHE_TTL_MS = 5_000;
const PSI_STRATEGIES: readonly Strategy[] = ['desktop', 'mobile'];
const PSI_SCORE_FIELDS = ['performance', 'accessibility', 'bestPractices', 'seo'] as const;

type StoredScores = Record<Strategy, unknown>;
type PsiRead = { psiLastRun: string | null; scores: StoredScores };

const NO_SCORES: StoredScores = { desktop: null, mobile: null };

let _psiCache: (PsiRead & { cachedAt: number }) | null = null;

async function readPsi(now: number): Promise<PsiRead> {
  if (_psiCache && now - _psiCache.cachedAt < STATUS_CACHE_TTL_MS) return _psiCache;
  const [psiLastRun, entries] = await Promise.all([
    getRedis().get<string>(PSI_LAST_RUN_KEY),
    Promise.all(
      PSI_STRATEGIES.map(
        async (strategy) =>
          [strategy, await getRedis().get<unknown>(lighthouseScoresKey(strategy))] as const,
      ),
    ),
  ]);
  const scores = { ...NO_SCORES };
  for (const [strategy, value] of entries) scores[strategy] = value;
  _psiCache = { psiLastRun, scores, cachedAt: now };
  return _psiCache;
}

type Signals = {
  runs: Awaited<ReturnType<typeof readJobRuns>> | null;
  contactGiveUps: number | null;
};

let _signalsCache: (Signals & { cachedAt: number }) | null = null;

function readOrNull<T>(read: Promise<T>): Promise<T | null> {
  return read.catch((error: unknown) => {
    log.warn('status signal unavailable', { err: error });
    return null;
  });
}

async function readSignals(now: number): Promise<Signals> {
  if (_signalsCache && now - _signalsCache.cachedAt < STATUS_CACHE_TTL_MS) return _signalsCache;
  const [runs, contactGiveUps] = await Promise.all([
    readOrNull(readJobRuns()),
    readOrNull(countContactGiveUps()),
  ]);
  const signals = { runs, contactGiveUps };
  if (runs !== null && contactGiveUps !== null) _signalsCache = { ...signals, cachedAt: now };
  return signals;
}

function isUsableScore(value: unknown, now: number): boolean {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  if (!PSI_SCORE_FIELDS.every((field) => Number.isFinite(record[field]))) return false;
  const fetchedAtMs =
    typeof record.fetchedAt === 'string' ? new Date(record.fetchedAt).getTime() : Number.NaN;
  return !Number.isNaN(fetchedAtMs) && now - fetchedAtMs <= PSI_STALE_MS;
}

export async function GET(req: NextRequest): Promise<Response> {
  await connection();
  const sha = commitSha();

  try {
    const { success } = await getHealthzLimit().limit(await clientRateLimitKey(req));
    if (!success) {
      return err({
        requestId: crypto.randomUUID(),
        status: HTTP_STATUS.tooManyRequests,
        code: 'rate_limited',
        message: 'too many requests',
        extraHeaders: { 'Cache-Control': 'no-store', 'Retry-After': RETRY_AFTER_SECONDS },
      });
    }
  } catch (error) {
    log.warn('status rate-limit unavailable, allowing request', { err: error });
  }

  let psiLastRun: string | null = null;
  let scores = NO_SCORES;
  const signalsRead = readSignals(Date.now());
  try {
    ({ psiLastRun, scores } = await readPsi(Date.now()));
  } catch {
    psiLastRun = null;
    scores = NO_SCORES;
  }
  const { runs, contactGiveUps } = await signalsRead;

  const now = Date.now();
  const lastRunMs = psiLastRun ? new Date(psiLastRun).getTime() : Number.NaN;
  const psiAgeMs = Number.isNaN(lastRunMs) ? null : Math.max(0, now - lastRunMs);
  const psiScores = {
    desktop: isUsableScore(scores.desktop, now),
    mobile: isUsableScore(scores.mobile, now),
  };
  const stale =
    psiAgeMs === null || psiAgeMs > PSI_STALE_MS || !psiScores.desktop || !psiScores.mobile;

  const jobs = runs === null ? null : jobStatuses(runs, now);

  return Response.json(
    { sha, stale, psiLastRun, psiAgeMs, psiScores, jobs, contactGiveUps },
    { status: HTTP_STATUS.ok, headers: { 'Cache-Control': 'no-store' } },
  );
}
