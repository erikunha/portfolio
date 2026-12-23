'use client';

import { HTTP_OK, HTTP_SERVICE_UNAVAILABLE, HTTP_TOO_MANY_REQUESTS } from '@/lib/http/http-status';
import { postJson } from '@/lib/http/post-json';
import { parseRetryAfter, RETRY_AFTER_HEADER } from '@/lib/http/stream-protocol';
import { removeRef } from '@/lib/state/request-refs.client';

export const FORGET_ENDPOINT = '/api/log/forget';
export const FORGET_TIMEOUT_MS = 20_000;

const ABORT_ERROR_NAME = 'AbortError';

export const FORGET_OUTCOME = {
  Deleted: 'deleted',
  RateLimited: 'rate-limited',
  Unavailable: 'unavailable',
  Offline: 'offline',
  TimedOut: 'timed-out',
  Failed: 'failed',
} as const;

export type ForgetResult =
  | { outcome: typeof FORGET_OUTCOME.Deleted }
  | { outcome: typeof FORGET_OUTCOME.RateLimited; retryAfter: number | null }
  | { outcome: typeof FORGET_OUTCOME.Unavailable }
  | { outcome: typeof FORGET_OUTCOME.Offline }
  | { outcome: typeof FORGET_OUTCOME.TimedOut }
  | { outcome: typeof FORGET_OUTCOME.Failed };

export type ForgetBatch = {
  results: { id: string; result: ForgetResult }[];
  unattempted: string[];
};

export function wasForgotten(result: ForgetResult): boolean {
  return result.outcome === FORGET_OUTCOME.Deleted;
}

export async function forgetRequest(id: string): Promise<ForgetResult> {
  let result: ForgetResult;
  try {
    const { response } = await postJson(
      FORGET_ENDPOINT,
      { requestId: id },
      { timeoutMs: FORGET_TIMEOUT_MS },
    );
    if (response.status === HTTP_OK) result = { outcome: FORGET_OUTCOME.Deleted };
    else if (response.status === HTTP_TOO_MANY_REQUESTS) {
      result = {
        outcome: FORGET_OUTCOME.RateLimited,
        retryAfter: parseRetryAfter(response.headers.get(RETRY_AFTER_HEADER)),
      };
    } else if (response.status === HTTP_SERVICE_UNAVAILABLE) {
      result = { outcome: FORGET_OUTCOME.Unavailable };
    } else result = { outcome: FORGET_OUTCOME.Failed };
  } catch (error) {
    const timedOut = error instanceof DOMException && error.name === ABORT_ERROR_NAME;
    result = { outcome: timedOut ? FORGET_OUTCOME.TimedOut : FORGET_OUTCOME.Offline };
  }
  if (wasForgotten(result)) removeRef(id);
  return result;
}

export async function forgetMany(
  ids: readonly string[],
  forget?: (id: string) => Promise<ForgetResult>,
): Promise<ForgetBatch> {
  const send = forget ?? forgetRequest;
  const results: ForgetBatch['results'] = [];
  for (const [index, id] of ids.entries()) {
    const result = await send(id);
    results.push({ id, result });
    if (result.outcome === FORGET_OUTCOME.RateLimited) {
      return { results, unattempted: ids.slice(index + 1) };
    }
  }
  return { results, unattempted: [] };
}
