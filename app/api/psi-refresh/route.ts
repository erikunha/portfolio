import { revalidateTag } from 'next/cache';
import type { NextRequest } from 'next/server';
import { EMAIL_ADDRESS } from '@/content/social-urls';
import {
  type RefreshedScores,
  refreshScores,
  type Strategy,
} from '@/features/measured/server/lighthouse-scores';
import { PSI_SCORES_CACHE_TAG } from '@/features/measured/server/measured-cache-tags';
import { env } from '@/lib/env';
import { HTTP_STATUS } from '@/lib/http/http-status';
import { log } from '@/lib/log/log';
import { sendMail } from '@/lib/mail/mail';
import { getRedis } from '@/lib/redis/redis';
import { requireCron } from '@/lib/server/cron-auth';
import { JOB, recordJobRun } from '@/lib/server/job-runs';
import { err, ok } from '@/lib/server/route';

const PSI_CONSEC_KEY = (s: Strategy) => `meta:psi-consec-failures:${s}`;
const PSI_CONSEC_TTL_S = 604_800;
const PSI_ALERT_THRESHOLD = 3;
const RESEND_ALERT_TIMEOUT_MS = 5_000;
const PSI_ALERT_FROM = 'alerts@erikunha.dev';
const REVALIDATE_PROFILE = 'max';
const REFRESH_FAILED_CODE = 'refresh_failed';

export const maxDuration = 60;

type StrategyResult = readonly [Strategy, PromiseSettledResult<RefreshedScores>];

interface FailureStreak {
  strategy: Strategy;
  count: number;
  error: string;
}

const reasonText = (reason: unknown): string =>
  reason instanceof Error ? reason.message : String(reason);

function split(r: PromiseSettledResult<RefreshedScores>) {
  if (r.status !== 'fulfilled') return { scores: null, metrics: null };
  const { metrics, ...scores } = r.value;
  return { scores, metrics: metrics ?? null };
}

function logFailures(requestId: string, results: readonly StrategyResult[]): void {
  const errors = results
    .flatMap(([s, r]) => (r.status === 'rejected' ? [`${s}: ${reasonText(r.reason)}`] : []))
    .join('; ');

  log.error('psi-refresh failed', { requestId, errors });
}

const failureIssues = (results: readonly StrategyResult[]) =>
  results.flatMap(([strategy, r]) =>
    r.status === 'rejected' ? [{ path: [strategy], code: REFRESH_FAILED_CODE }] : [],
  );

async function recordStreak([strategy, result]: StrategyResult): Promise<
  FailureStreak | undefined
> {
  const key = PSI_CONSEC_KEY(strategy);
  if (result.status === 'fulfilled') {
    await getRedis().del(key);
    return undefined;
  }
  const pipe = getRedis().pipeline();
  pipe.incr(key);
  pipe.expire(key, PSI_CONSEC_TTL_S);
  const [count] = await pipe.exec<[number, number]>();
  if (count < PSI_ALERT_THRESHOLD) return undefined;
  return { strategy, count, error: reasonText(result.reason) };
}

async function recordStreaks(results: readonly StrategyResult[]): Promise<FailureStreak[]> {
  const streaks = await Promise.all(
    results.map(async (entry) => {
      try {
        return await recordStreak(entry);
      } catch (counterErr) {
        log.error(
          'psi-refresh: consecutive-failure counter update failed for a strategy; that strategy skipped this run',
          { strategy: entry[0], err: counterErr },
        );
        return undefined;
      }
    }),
  );
  return streaks.filter((streak) => streak !== undefined);
}

async function sendStreakAlert(streaks: readonly FailureStreak[]): Promise<void> {
  if (!env.RESEND_API_KEY) {
    log.error('psi-refresh: RESEND_API_KEY not set, skipping alert');
    return;
  }
  try {
    const alertText = streaks
      .map((o) => `${o.strategy}: ${o.count} consecutive failures: ${o.error}`)
      .join('\n');
    const { error: sendError } = await sendMail({
      from: PSI_ALERT_FROM,
      to: EMAIL_ADDRESS,
      subject: '[portfolio] psi-refresh cron failed',
      text: `One or more PSI strategies have reached ${PSI_ALERT_THRESHOLD}+ consecutive failures.\n\n${alertText}\nTimestamp: ${new Date().toISOString()}`,
      timeoutMs: RESEND_ALERT_TIMEOUT_MS,
    });
    if (sendError) {
      log.error('psi-refresh alert email API error', { err: sendError });
    }
  } catch (alertErr) {
    log.error('psi-refresh alert email failed to send', { err: alertErr });
  }
}

async function publishRefresh(): Promise<void> {
  revalidateTag(PSI_SCORES_CACHE_TAG, REVALIDATE_PROFILE);
  try {
    await getRedis().set('meta:psi-last-run', new Date().toISOString());
  } catch (redisErr) {
    log.error('psi-refresh: failed to write meta:psi-last-run; /api/status will report stale', {
      err: redisErr,
    });
  }
}

export async function GET(req: NextRequest): Promise<Response> {
  const denied = requireCron(req);
  if (denied) return denied;

  const requestId = crypto.randomUUID();
  const t0 = Date.now();
  const [desktopResult, mobileResult] = await Promise.allSettled([
    refreshScores('desktop'),
    refreshScores('mobile'),
  ]);

  const desktop = split(desktopResult);
  const mobile = split(mobileResult);
  const result = {
    desktop: desktop.scores,
    mobile: mobile.scores,
    metrics: { desktop: desktop.metrics, mobile: mobile.metrics },
    durationMs: Date.now() - t0,
  };

  const anyFailed = desktopResult.status === 'rejected' || mobileResult.status === 'rejected';
  const anySucceeded = desktopResult.status === 'fulfilled' || mobileResult.status === 'fulfilled';
  const results: readonly StrategyResult[] = [
    ['desktop', desktopResult],
    ['mobile', mobileResult],
  ];

  if (anyFailed) logFailures(requestId, results);

  const overThreshold = await recordStreaks(results);
  if (overThreshold.length > 0) await sendStreakAlert(overThreshold);
  if (anySucceeded) await publishRefresh();
  if (!anyFailed) await recordJobRun(JOB.psiRefresh);

  log.info('psi-refresh completed', { requestId, durationMs: result.durationMs, anyFailed });
  if (anyFailed) {
    return err({
      requestId,
      status: HTTP_STATUS.internalServerError,
      code: REFRESH_FAILED_CODE,
      message: 'psi refresh failed',
      issues: failureIssues(results),
    });
  }
  return ok({ requestId, data: result });
}
