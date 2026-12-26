import type { Instrumentation } from 'next';
import { log } from '@/lib/log/log';
import { describeError } from '@/lib/log/log-error';
import { utcDay } from '@/lib/time/time';

const QUERY_SEPARATOR = '?';
const REQUEST_ERROR_LOG_MESSAGE = 'request.error';

function digestOf(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('digest' in error)) return undefined;
  return String(error.digest);
}

async function recordForDigest(error: unknown, routePath: string): Promise<void> {
  if (process.env.NEXT_RUNTIME === 'edge') return;
  try {
    const { getErrorServerDailyLimit } = await import('@/lib/rate-limit/rate-limit');
    const day = utcDay(new Date());
    const { success } = await getErrorServerDailyLimit().limit();
    const { markCapReached, serverErrorReport, storeErrorReport } = await import(
      '@/features/errors/server/error-store'
    );
    const errId = crypto.randomUUID();
    if (!success) {
      log.warn('server error daily cap reached, dropping record', { routePath });
      await markCapReached('server', day, errId);
      return;
    }
    await storeErrorReport(serverErrorReport(error, routePath, digestOf(error)), {
      source: 'server',
      errId,
      requestId: errId,
      day,
    });
  } catch (storeErr) {
    log.warn('server error record failed', { err: storeErr });
  }
}

export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  await log.error(REQUEST_ERROR_LOG_MESSAGE, {
    digest: digestOf(error),
    errorName: describeError(error).name,
    path: request.path.split(QUERY_SEPARATOR)[0],
    method: request.method,
    routerKind: context.routerKind,
    routePath: context.routePath,
    routeType: context.routeType,
    renderSource: context.renderSource,
  });
  const { afterResponse } = await import('@/lib/server/after-response');
  await afterResponse(() => recordForDigest(error, context.routePath))?.unattached;
};
