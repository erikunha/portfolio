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

const PSI_CONSEC_KEY = (s: Strategy) => `meta:psi-consec-failures:${s}`;
const PSI_CONSEC_TTL_S = 604_800;
const PSI_ALERT_THRESHOLD = 3;
const RESEND_ALERT_TIMEOUT_MS = 5_000;
const PSI_ALERT_FROM = 'alerts@erikunha.dev';
const REVALIDATE_PROFILE = 'max';

export const maxDuration = 60;

export async function GET(req: NextRequest): Promise<Response> {
  const denied = requireCron(req);
  if (denied) return denied;

  const t0 = Date.now();
  const [desktopResult, mobileResult] = await Promise.allSettled([
    refreshScores('desktop'),
    refreshScores('mobile'),
  ]);

  const split = (r: PromiseSettledResult<RefreshedScores>) => {
    if (r.status !== 'fulfilled') return { scores: null, metrics: null };
    const { metrics, ...scores } = r.value;
    return { scores, metrics: metrics ?? null };
  };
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

  if (anyFailed) {
    const errors = (
      [
        ['desktop', desktopResult],
        ['mobile', mobileResult],
      ] as Array<[string, PromiseSettledResult<unknown>]>
    )
      .filter((e): e is [string, PromiseRejectedResult] => e[1].status === 'rejected')
      .map(([s, r]) => `${s}: ${r.reason instanceof Error ? r.reason.message : String(r.reason)}`)
      .join('; ');

    log.error('psi-refresh failed', { errors });
  }

  const strategies: Array<['desktop' | 'mobile', PromiseSettledResult<unknown>]> = [
    ['desktop', desktopResult],
    ['mobile', mobileResult],
  ];
  const overThreshold: Array<{ strategy: string; count: number; error: string }> = [];
  for (const [name, r] of strategies) {
    try {
      const key = PSI_CONSEC_KEY(name);
      if (r.status === 'fulfilled') {
        await getRedis().del(key);
      } else {
        const pipe = getRedis().pipeline();
        pipe.incr(key);
        pipe.expire(key, PSI_CONSEC_TTL_S);
        const [count] = await pipe.exec<[number, number]>();
        if (count >= PSI_ALERT_THRESHOLD) {
          overThreshold.push({
            strategy: name,
            count,
            error: r.reason instanceof Error ? r.reason.message : String(r.reason),
          });
        }
      }
    } catch (counterErr) {
      log.error(
        'psi-refresh: consecutive-failure counter update failed for a strategy; that strategy skipped this run',
        { strategy: name, err: counterErr },
      );
    }
  }

  if (overThreshold.length > 0) {
    const apiKey = env.RESEND_API_KEY;
    if (!apiKey) {
      log.error('psi-refresh: RESEND_API_KEY not set, skipping alert');
    } else {
      try {
        const alertText = overThreshold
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
  }

  if (anySucceeded) {
    revalidateTag(PSI_SCORES_CACHE_TAG, REVALIDATE_PROFILE);
    try {
      await getRedis().set('meta:psi-last-run', new Date().toISOString());
    } catch (redisErr) {
      log.error('psi-refresh: failed to write meta:psi-last-run; /api/status will report stale', {
        err: redisErr,
      });
    }
  }

  log.info('psi-refresh completed', { durationMs: result.durationMs, anyFailed });
  return Response.json(result, {
    status: anyFailed ? HTTP_STATUS.internalServerError : HTTP_STATUS.ok,
  });
}
