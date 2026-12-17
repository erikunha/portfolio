import { describe, expect, it, vi } from 'vitest';

const { mockGenerateText } = vi.hoisted(() => ({ mockGenerateText: vi.fn() }));
vi.mock('ai', () => ({ generateText: mockGenerateText }));

import { ASK_RETRY_BACKOFF_MS, withTransportRetry } from '@/evals/ask/ask-retry';
import { judge } from '@/evals/ask/judge';
import { judgeRepeated } from '@/evals/ask/judge-repeats';

const item = { id: 'q1', question: 'Q?', kind: 'factual', expect: 'must convey X' };
const noSleep = async (_ms: number): Promise<void> => undefined;

describe('eval clock seams', () => {
  it('transport retry hands its doubling backoff to the injected sleep', async () => {
    const sleep = vi.fn(noSleep);
    await withTransportRetry(async () => ({ kind: 'rejected', status: 503, detail: 'x' }), {
      sleep,
    });
    expect(sleep.mock.calls.map(([ms]) => ms)).toEqual([
      ASK_RETRY_BACKOFF_MS,
      ASK_RETRY_BACKOFF_MS * 2,
    ]);
  });

  it('judge hands its doubling backoff to the injected sleep', async () => {
    mockGenerateText.mockReset();
    mockGenerateText.mockRejectedValue(new Error('blip'));
    const sleep = vi.fn(noSleep);
    await judge(item, 'a', { model: 'm', sleep });
    expect(sleep.mock.calls.map(([ms]) => ms)).toEqual([1000, 2000]);
  });

  it('judgeRepeated forwards the injected sleep to every repeat', async () => {
    mockGenerateText.mockReset();
    mockGenerateText.mockRejectedValue(new Error('blip'));
    const sleep = vi.fn(noSleep);
    await judgeRepeated(item, 'a', { model: 'm', sleep }, 2);
    expect(sleep).toHaveBeenCalledTimes(4);
  });
});
