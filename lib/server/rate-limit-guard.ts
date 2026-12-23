import 'server-only';

import { unstable_rethrow } from 'next/navigation';
import { HTTP_STATUS } from '@/lib/http/http-status';
import { RETRY_AFTER_HEADER, retryAfterSeconds } from '@/lib/http/stream-protocol';
import { log } from '@/lib/log/log';
import { describeError } from '@/lib/log/log-error';
import type { ClientRateLimiter } from '@/lib/rate-limit/rate-limit';
import { clientRateLimitKey } from '@/lib/server/rate-limit-key';
import { err, type RequestEventState, withRequestEvent } from '@/lib/server/route';

export function withRateLimit<TReq extends Request>(
  handler: (req: TReq) => Promise<Response>,
  getLimiter: () => ClientRateLimiter,
  message: string,
): (req: TReq) => Promise<Response> {
  return (req) => {
    const state: RequestEventState = { requestId: crypto.randomUUID(), rateLimited: false };
    return withRequestEvent(req, state, async () => {
      try {
        const { success, reset } = await getLimiter().limit(await clientRateLimitKey(req));
        if (!success) {
          state.rateLimited = true;
          const retryAfter = retryAfterSeconds(reset, Date.now());
          return err({
            requestId: state.requestId,
            status: HTTP_STATUS.tooManyRequests,
            code: 'rate_limited',
            message,
            ...(retryAfter === null
              ? {}
              : { extraHeaders: { [RETRY_AFTER_HEADER]: String(retryAfter) } }),
          });
        }
      } catch (limitErr) {
        unstable_rethrow(limitErr);
        log.warn('rate-limit unavailable, allowing request', { error: describeError(limitErr) });
      }
      return handler(req);
    });
  };
}
