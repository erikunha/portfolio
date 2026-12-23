import type { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { finishWith, textChunks } from '@/features/ask/testing/ask-model';
import { askRequest, readBody } from '@/features/ask/testing/ask-route';
import { getContactMessage, getPendingContactIds } from '@/features/contact/server/outbox';
import {
  driveAbortTimeoutWithFakeTimers,
  stalledUntilAborted,
} from '@/tests/mocks/stalled-resend-send';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { type LogSpy, spyOnLog } from '@/tests/support/log';

const gatewayFetch = vi.fn<typeof fetch>();

vi.mock('@/lib/redis/redis', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/redis/redis')>()),
  ...(await import('@/tests/support/fake-redis')).fakeRedisModule(),
}));
vi.mock('@upstash/ratelimit', () => ({
  Ratelimit: Object.assign(
    class {
      limit = async () => ({ success: true });
    },
    { slidingWindow: () => ({}), fixedWindow: () => ({}) },
  ),
}));

function gatewayResponse(): Response {
  const parts = [
    ...textChunks('ok'),
    finishWith('stop', 'stop', { inputTokens: 10, outputTokens: 1 }),
  ];
  return new Response(parts.map((part) => `data: ${JSON.stringify(part)}\n\n`).join(''), {
    headers: { 'Content-Type': 'text/event-stream' },
  });
}

let logs: LogSpy;

beforeEach(async () => {
  vi.stubEnv('RESEND_API_KEY', 'fake-key-for-tests');
  redis.recover();
  await redis.flushall();
  logs = spyOnLog();
  gatewayFetch.mockReset();
  gatewayFetch.mockRejectedValue(new Error('Unexpected fetch in timeout test'));
  vi.stubGlobal('fetch', gatewayFetch);
});

afterEach(() => {
  logs.restore();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

const resendSendMock = vi.fn();
vi.mock('resend', async () =>
  (await import('@/__tests__/helpers/modules')).resendModule(resendSendMock),
);

function makeRequest(url: string, body: unknown): NextRequest {
  return askRequest(body, { url });
}

describe('/api/ask: AI Gateway stream-initiation timeout', () => {
  beforeEach(() => {
    vi.stubEnv('ASK_ENABLED', 'true');
    vi.stubEnv('AI_GATEWAY_API_KEY', 'fake-gateway-key');
  });

  function makeRequestTo(question: string): NextRequest {
    return askRequest({ question });
  }

  it('passes an AbortSignal stream-initiation deadline to streamText', async () => {
    gatewayFetch.mockResolvedValueOnce(gatewayResponse());
    vi.useFakeTimers();
    driveAbortTimeoutWithFakeTimers();
    const { POST } = await import('@/app/api/ask/route');
    const res = await POST(makeRequestTo('Who is Erik?'));
    expect(res.status).toBe(200);
    expect(await readBody(res)).toBe('ok');

    expect(gatewayFetch).toHaveBeenCalledOnce();
    const signal = gatewayFetch.mock.calls[0]?.[1]?.signal;
    expect(signal).toBeInstanceOf(AbortSignal);
    expect(signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(29_999);
    expect(signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(signal?.aborted).toBe(true);
  });

  it('routes through the AI Gateway with the plain provider/model string', async () => {
    gatewayFetch.mockResolvedValueOnce(gatewayResponse());
    const { POST } = await import('@/app/api/ask/route');
    const res = await POST(makeRequestTo('Who is Erik?'));
    expect(res.status).toBe(200);
    expect(await readBody(res)).toBe('ok');

    expect(gatewayFetch).toHaveBeenCalledOnce();
    const [url, options] = gatewayFetch.mock.calls[0] ?? [];
    expect(url).toBe('https://ai-gateway.vercel.sh/v4/ai/language-model');
    expect(new Headers(options?.headers).get('ai-language-model-id')).toBe(
      'anthropic/claude-haiku-5.5',
    );
  });
});

describe('/api/contact: Resend send 10s timeout', () => {
  beforeEach(() => {
    resendSendMock.mockReset();
  });

  it('resolves with the message persisted even when Resend never responds', async () => {
    resendSendMock.mockImplementationOnce(stalledUntilAborted);
    vi.useFakeTimers();
    driveAbortTimeoutWithFakeTimers();

    const { POST } = await import('@/app/api/contact/route');
    const resPromise = POST(
      makeRequest('http://localhost/api/contact', {
        name: 'Real Name',
        email: 'real@example.com',
        message: 'A perfectly long-enough legitimate message',
      }),
    );

    await vi.waitFor(() => expect(resendSendMock).toHaveBeenCalledOnce());
    await vi.advanceTimersByTimeAsync(10_000);
    const res = await resPromise;

    expect(res.status).toBe(202);
    expect(await res.json()).toMatchObject({ ok: false, error: { code: 'queued' } });
    const pending = await getPendingContactIds();
    expect(pending).toHaveLength(1);
    expect(await getContactMessage(pending[0] ?? '')).toMatchObject({
      name: 'Real Name',
      email: 'real@example.com',
      message: 'A perfectly long-enough legitimate message',
    });
    expect(resendSendMock).toHaveBeenCalledOnce();

    expect(logs.error).toHaveBeenCalledWith(
      'contact delivery unavailable',
      expect.objectContaining({ requestId: expect.any(String), msgId: expect.any(String) }),
    );
  });
});
