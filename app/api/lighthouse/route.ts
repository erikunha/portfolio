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
import { err, ok, withRequestEvent } from '@/lib/server/route';

async function isOverLimit(req: NextRequest): Promise<boolean> {
  try {
    const { success } = await getLighthouseLimit().limit(await clientRateLimitKey(req));
    return !success;
  } catch (error) {
    unstable_rethrow(error);
    log.warn('lighthouse rate-limit unavailable, allowing request', { err: error });
    return false;
  }
}

function refuse(requestId: string): Response {
  return err({
    requestId,
    status: HTTP_STATUS.tooManyRequests,
    code: 'rate_limited',
    message: 'too many requests',
    extraHeaders: { 'Cache-Control': 'no-store' },
  });
}

async function serveScores(requestId: string): Promise<Response> {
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
  } catch (error) {
    log.warn('lighthouse scores unavailable, serving the fallback', { requestId, err: error });
    return ok({
      requestId,
      data: LIGHTHOUSE_FALLBACK,
      extraHeaders: { 'Cache-Control': 'no-store' },
    });
  }
}

export async function GET(req: NextRequest): Promise<Response> {
  const rateLimited = await isOverLimit(req);
  const state = { requestId: crypto.randomUUID(), rateLimited };
  return withRequestEvent(req, state, async () =>
    rateLimited ? refuse(state.requestId) : serveScores(state.requestId),
  );
}
