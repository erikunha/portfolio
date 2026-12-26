import { unstable_rethrow } from 'next/navigation';
import type { NextRequest } from 'next/server';
import {
  getScores,
  LIGHTHOUSE_FALLBACK,
  LIGHTHOUSE_TTL_S,
} from '@/features/measured/server/lighthouse-scores';
import { HTTP_STATUS } from '@/lib/http/http-status';
import { log } from '@/lib/log/log';
import { getLighthouseLimit } from '@/lib/rate-limit/rate-limit';
import { clientRateLimitKey } from '@/lib/server/rate-limit-key';
import { err, ok } from '@/lib/server/route';

export async function GET(req: NextRequest): Promise<Response> {
  try {
    const { success } = await getLighthouseLimit().limit(await clientRateLimitKey(req));
    if (!success) {
      return err({
        requestId: crypto.randomUUID(),
        status: HTTP_STATUS.tooManyRequests,
        code: 'rate_limited',
        message: 'too many requests',
        extraHeaders: { 'Cache-Control': 'no-store' },
      });
    }
  } catch (error) {
    unstable_rethrow(error);
    log.warn('lighthouse rate-limit unavailable, allowing request', { err: error });
  }

  const requestId = crypto.randomUUID();
  try {
    const scores = await getScores();
    const isFallback = scores.fetchedAt === LIGHTHOUSE_FALLBACK.fetchedAt;
    return ok({
      requestId,
      data: scores,
      extraHeaders: isFallback
        ? { 'Cache-Control': 'no-store' }
        : { 'Cache-Control': `public, max-age=${LIGHTHOUSE_TTL_S}, stale-while-revalidate=3600` },
    });
  } catch {
    return ok({
      requestId,
      data: LIGHTHOUSE_FALLBACK,
      extraHeaders: { 'Cache-Control': 'no-store' },
    });
  }
}
