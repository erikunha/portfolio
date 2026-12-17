import { describe, expect, it, vi } from 'vitest';
import { ASK_RETRY_BACKOFF_MS, withTransportRetry } from '@/evals/ask/ask-retry';

describe('eval clock seams', () => {
  it('transport retry hands its doubling backoff to the injected sleep', async () => {
    const sleep = vi.fn(async (_ms: number): Promise<void> => undefined);
    await withTransportRetry(async () => ({ kind: 'rejected', status: 503, detail: 'x' }), {
      sleep,
    });
    expect(sleep.mock.calls.map(([ms]) => ms)).toEqual([
      ASK_RETRY_BACKOFF_MS,
      ASK_RETRY_BACKOFF_MS * 2,
    ]);
  });
});
