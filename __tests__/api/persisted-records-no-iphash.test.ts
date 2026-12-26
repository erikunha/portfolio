import { createHash } from 'node:crypto';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resendModule } from '@/__tests__/helpers/modules';
import { askRequest } from '@/features/ask/testing/ask-route';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import type { LogSpy } from '@/tests/support/log';

const CALLER_IP = '203.0.113.9';
const SALT = 'synthetic-test-salt';
const IP_HASH = createHash('sha256')
  .update(CALLER_IP + SALT)
  .digest('hex')
  .slice(0, 16);
const CALLER_HEADERS = { 'x-forwarded-for': CALLER_IP };
const CONVERSATION = '6f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b';

const afterMock = vi.hoisted(() => vi.fn());
const send = vi.hoisted(() => vi.fn());
let logs: LogSpy;

vi.mock('next/server', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/server')>()),
  after: afterMock,
}));
vi.mock('@/features/ask/server/model', async () => {
  const { streamingModel, textChunks, finishWith } = await import(
    '@/features/ask/testing/ask-model'
  );
  return {
    ASK_MODEL: streamingModel([
      ...textChunks('Erik builds web applications.'),
      finishWith('stop', undefined, { inputTokens: 2000, outputTokens: 40 }),
    ]),
  };
});
vi.mock('@/lib/redis/redis', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/redis/redis')>()),
  ...(await import('@/tests/support/fake-redis')).fakeRedisModule(redis),
}));
vi.mock('resend', async () => resendModule(send));

const IP_FIELD = 'ipHash';
const LOCK_HOLDER = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

function persistedValues(): string[] {
  return redis
    .callsOf('set')
    .filter(({ args }) => {
      if (!String(args[0]).startsWith('ask:dedup:')) return true;
      expect(args[1]).toMatch(LOCK_HOLDER);
      return false;
    })
    .map(({ args }) => String(args[1]));
}

function expectNoIpDerivedData(serialized: string): void {
  const record = JSON.parse(serialized) as Record<string, unknown>;
  expect(Object.keys(record)).not.toContain(IP_FIELD);
  expect(serialized).not.toContain(IP_HASH);
  expect(serialized).not.toContain(CALLER_IP);
}

async function askAndSettle(body: Record<string, unknown>): Promise<void> {
  const { POST } = await import('@/app/api/ask/route');
  const res = await POST(askRequest(body, { headers: CALLER_HEADERS }));
  await res.text();
  const [task] = (afterMock.mock.calls[0] ?? []) as [(() => Promise<void>)?];
  await task?.();
}

function contactRequest(): NextRequest {
  return new NextRequest('http://localhost/api/contact', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...CALLER_HEADERS },
    body: JSON.stringify({
      name: 'Visitor',
      email: 'visitor@example.com',
      message: 'A private contact message.',
    }),
  });
}

describe('persisted records hold no IP hash', () => {
  beforeEach(async () => {
    vi.stubEnv('DEPLOY_SALT', SALT);
    vi.stubEnv('ASK_ENABLED', 'true');
    vi.clearAllMocks();
    vi.stubEnv('RESEND_API_KEY', 'test-key');
    redis.recover();
    await redis.flushall();
    redis.clearCalls();
    logs = (await import('@/tests/support/log')).spyOnLog();
    send.mockResolvedValue({ data: { id: 'accepted' }, error: null });
  });

  afterEach(() => {
    logs.restore();
    vi.unstubAllEnvs();
  });

  it('writes an ask record without the hash when it has no conversation id', async () => {
    await askAndSettle({ question: 'who is erik?' });

    const values = persistedValues();
    expect(values).toHaveLength(1);
    expectNoIpDerivedData(values[0] ?? '');
    expect(JSON.parse(values[0] ?? '')).toMatchObject({ question: 'who is erik?' });
  });

  it('writes an ask record without the hash when it joins a conversation', async () => {
    await askAndSettle({ question: 'who is erik?', conversationId: CONVERSATION });

    const values = persistedValues();
    expect(values).toHaveLength(2);
    for (const value of values) {
      expectNoIpDerivedData(value);
      expect(JSON.parse(value)).toMatchObject({ conversationId: CONVERSATION });
    }
  });

  it('writes a delivered contact message without the hash', async () => {
    const { POST } = await import('@/app/api/contact/route');
    const res = await POST(contactRequest());

    expect(res.status).toBe(200);
    const values = persistedValues();
    expect(values).toHaveLength(1);
    expectNoIpDerivedData(values[0] ?? '');
    expect(JSON.parse(values[0] ?? '')).toMatchObject({
      name: 'Visitor',
      email: 'visitor@example.com',
      message: 'A private contact message.',
    });
  });

  it('writes a queued contact message without the hash', async () => {
    send.mockResolvedValueOnce({ data: null, error: { message: 'rejected' } });
    const { POST } = await import('@/app/api/contact/route');
    const res = await POST(contactRequest());

    expect(res.status).toBe(202);
    const values = persistedValues();
    expect(values).toHaveLength(1);
    expectNoIpDerivedData(values[0] ?? '');
  });

  it('still delivers a record stored before the field was dropped', async () => {
    const legacy = {
      name: 'Visitor',
      email: 'visitor@example.com',
      message: 'Stored with the old shape.',
      receivedAt: new Date().toISOString(),
      ipHash: 'legacy-hash',
    };
    await redis.set('contact:msg:legacy-1', JSON.stringify(legacy));
    const { getContactMessage } = await import('@/features/contact/server/outbox');
    const { sendContactMessage } = await import('@/features/contact/server/delivery');

    const stored = await getContactMessage('legacy-1');
    expect(stored).not.toBeNull();
    expect(await sendContactMessage('legacy-1', stored ?? legacy, 'req-1')).toBe(true);
    expect(send.mock.calls[0]?.[0].text).toContain('Stored with the old shape.');
  });
});
