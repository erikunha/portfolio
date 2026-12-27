import { webcrypto } from 'node:crypto';
import { within } from '@testing-library/react';
import type { NextRequest } from 'next/server';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountClient } from '@/__tests__/helpers/render';
import { shellUi } from '@/content/shell-ui';
import { SITE_LOCALE } from '@/content/site-locale';
import { shellChrome } from '@/content/terminal-chrome';
import { askRequest } from '@/features/ask/testing/ask-route';
import { MOTION_CHOICE, MOTION_STORAGE_KEY } from '@/lib/motion/motion-change';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import type { LogSpy } from '@/tests/support/log';
import { installMatchMedia } from '@/tests/support/match-media';

vi.mock('@/lib/redis/redis', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/redis/redis')>()),
  ...(await import('@/tests/support/fake-redis')).fakeRedisModule(),
}));
let logs: LogSpy;

beforeEach(async () => {
  redis.recover();
  await redis.flushall();
  redis.clearCalls();
  const { spyOnLog } = await import('@/tests/support/log');
  logs = spyOnLog();
});

afterEach(() => {
  logs.restore();
  redis.recover();
});

describe('lib/ask-log: persistAskInteraction', () => {
  const interaction = {
    requestId: 'req-abc-123',
    ts: '2026-05-20T12:34:56.000Z',
    question: 'Q',
    answer: 'A',
    inputTokens: 10,
    outputTokens: 20,
    durationMs: 100,
    status: 'completed' as const,
  };

  it('writes to the date-partitioned ask:log: key with a 90-day TTL', async () => {
    const { persistAskInteraction } = await import('@/features/ask/server/interaction-log');
    await persistAskInteraction(interaction);

    expect(redis.callsOf('set')).toHaveLength(1);
    const [key, , opts] = redis.callsOf('set')[0]?.args ?? [];
    expect(String(key)).toBe('ask:log:2026-05-20:req-abc-123');
    expect(opts).toEqual({ ex: 7_776_000 });
  });

  it('cuts the question to 500 chars and keeps the answer up to the 4000 the route allows', async () => {
    const { persistAskInteraction } = await import('@/features/ask/server/interaction-log');
    await persistAskInteraction({
      ...interaction,
      question: 'q'.repeat(900),
      answer: 'a'.repeat(5000),
    });

    const record = (await redis.get('ask:log:2026-05-20:req-abc-123')) as {
      question: string;
      answer: string;
    };
    expect(record.question).toHaveLength(500);
    expect(record.answer).toHaveLength(4000);
  });

  it('fails quiet on a KV outage: never throws into the /api/ask path', async () => {
    redis.failCommand('set', new Error('Upstash down'));
    const { persistAskInteraction } = await import('@/features/ask/server/interaction-log');
    await expect(persistAskInteraction(interaction)).resolves.toBeUndefined();
    expect(logs.error).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ requestId: 'req-abc-123' }),
    );
  });

  it('logs no error when Redis is not configured', async () => {
    const { RedisNotConfiguredError } = await import('@/lib/redis/redis');
    redis.failCommand('set', new RedisNotConfiguredError());
    const { persistAskInteraction } = await import('@/features/ask/server/interaction-log');
    await expect(persistAskInteraction(interaction)).resolves.toBeUndefined();
    expect(logs.error).not.toHaveBeenCalled();
  });

  it('logs a KV failure as name and message only, never the raw error object', async () => {
    redis.failCommand(
      'set',
      Object.assign(new Error('Upstash down'), { command: ['SET', 'canary-question-9d2c'] }),
    );
    const { persistAskInteraction } = await import('@/features/ask/server/interaction-log');
    await persistAskInteraction(interaction);

    expect(
      logs.error,
      'a client error can carry the command it sent, which holds the stored question',
    ).toHaveBeenCalledWith('ask-log KV write failed', {
      requestId: 'req-abc-123',
      error: { name: 'Error', message: 'Upstash down' },
    });
  });
});

describe('/api/log/forget endpoint', () => {
  beforeEach(() => {
    vi.stubGlobal('crypto', webcrypto);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function makeRequest(body: Record<string, unknown>): NextRequest {
    return askRequest(body, { url: 'http://localhost/api/log/forget' });
  }

  const REAL_UUID = '11111111-2222-4333-8444-555555555555';

  it('DELETEs against the ask:log: key pattern for the given requestId', async () => {
    const key = `ask:log:${new Date().toISOString().slice(0, 10)}:${REAL_UUID}`;
    await redis.set(key, { requestId: REAL_UUID });
    const { POST } = await import('@/app/api/log/forget/route');
    const res = await POST(makeRequest({ requestId: REAL_UUID }));

    expect(res.status).toBe(200);
    expect(redis.callsOf('del')).toHaveLength(1);
    const deletedKeys = redis.callsOf('del')[0]?.args ?? [];
    expect(deletedKeys.length).toBeGreaterThan(0);
    for (const deletedKey of deletedKeys) {
      expect(String(deletedKey)).toMatch(
        /^(ask:log:\d{4}-\d{2}-\d{2}|ask:conv-of|contact:msg):11111111-2222-4333-8444-555555555555$/,
      );
    }
    expect(await redis.get(key)).toBeNull();
  });

  it('does NOT leak a deleted count on the success response (existence-oracle fix)', async () => {
    await redis.set(`contact:msg:${REAL_UUID}`, { requestId: REAL_UUID });
    const { POST } = await import('@/app/api/log/forget/route');
    const res = await POST(makeRequest({ requestId: REAL_UUID }));
    const body = (await res.json()) as Record<string, unknown>;
    expect(body).toEqual({ ok: true, requestId: expect.any(String) });
    expect('deleted' in body).toBe(false);
    expect(logs.info).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ deleted: 1 }),
    );
  });

  it('answers 413 payload_too_large for a body past the cap, before any delete', async () => {
    const { POST } = await import('@/app/api/log/forget/route');
    const res = await POST(makeRequest({ requestId: REAL_UUID, padding: 'x'.repeat(4096) }));
    expect(res.status).toBe(413);
    const body = (await res.json()) as { ok: false; error: { code: string } };
    expect(body.error.code).toBe('payload_too_large');
    expect(redis.callsOf('del')).toHaveLength(0);
  });

  it('rejects a non-UUID requestId with a 400 validation error', async () => {
    const { POST } = await import('@/app/api/log/forget/route');
    const res = await POST(makeRequest({ requestId: 'not-a-uuid' }));
    expect(res.status).toBe(400);
    const body = (await res.json()) as { ok: false; error: { code: string } };
    expect(body.error.code).toBe('validation_failed');
  });
});

describe('/api/ask privacy notice on the shell', () => {
  beforeEach(() => {
    installMatchMedia(false);
    localStorage.setItem(MOTION_STORAGE_KEY, MOTION_CHOICE.off);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.removeItem(MOTION_STORAGE_KEY);
  });
  it('renders a privacy notice mentioning 90-day retention and a deletion route', async () => {
    const { InteractiveShell } = await import(
      '@/features/ask/ui/InteractiveShell/InteractiveShell.client'
    );

    const { container, unmount } = await mountClient(
      createElement(InteractiveShell, {
        locale: SITE_LOCALE.en,
        ui: shellUi[SITE_LOCALE.en],
        chrome: shellChrome[SITE_LOCALE.en],
      }),
    );

    const shell = within(container);
    expect(shell.getByText(/90 days|90-day/)).toBeVisible();
    expect(shell.getByText('/api/log/forget')).toBeVisible();

    unmount();
  });
});

describe('lib/ask-log: persistAskInteraction minimization', () => {
  it('stores neither an email address nor a phone number from the question or the answer, and keeps the request id', async () => {
    const { persistAskInteraction } = await import('@/features/ask/server/interaction-log');
    await persistAskInteraction({
      requestId: 'req-pii-1',
      ts: '2026-11-07T12:00:00.000Z',
      question: 'Write to jane@example.com or call +55 11 99999-9999',
      answer: 'I cannot contact jane@example.com',
      inputTokens: 1,
      outputTokens: 1,
      durationMs: 1,
      status: 'completed',
    });

    const [key] = redis.callsOf('set')[0]?.args ?? [];
    expect(String(key)).toBe('ask:log:2026-11-07:req-pii-1');
    const stored = (await redis.get(String(key))) as {
      requestId: string;
      question: string;
      answer: string;
    };
    expect(stored.requestId).toBe('req-pii-1');
    expect(stored.question).not.toMatch(/jane@example\.com|99999-9999/);
    expect(stored.answer).not.toContain('jane@example.com');
  });

  it('redacts before truncating, so a cut address never leaves a readable prefix', async () => {
    const { persistAskInteraction } = await import('@/features/ask/server/interaction-log');
    const padding = 'x'.repeat(490);
    await persistAskInteraction({
      requestId: 'req-pii-2',
      ts: '2026-11-07T12:00:00.000Z',
      question: `${padding} jane.doe@example.com`,
      answer: 'A',
      inputTokens: 1,
      outputTokens: 1,
      durationMs: 1,
      status: 'completed',
    });

    const stored = (await redis.get('ask:log:2026-11-07:req-pii-2')) as { question: string };
    expect(stored.question).not.toContain('jane');
  });
});
