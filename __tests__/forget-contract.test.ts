import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askRequest } from '@/features/ask/testing/ask-route';

const TARGET = '11111111-2222-4333-8444-555555555555';
const SMOKE_TARGET = '00000000-0000-4000-8000-000000000000';
const CONVERSATION = '6f1d2c3b-4a5e-4f60-8a7b-9c0d1e2f3a4b';
const TARGET_KEY = `ask:log:2026-11-12:${TARGET}`;
const INDEX_KEY = `ask:conv:${CONVERSATION}`;
const NOW = new Date('2026-11-13T12:00:00.000Z');
const WAIT_SECONDS = 38;
const MS_PER_SECOND = 1000;
const STATUS_OK = 200;
const STATUS_TOO_MANY = 429;

const del = vi.fn(async (...keys: string[]) => keys.length);
const mget = vi.fn();
const smembers = vi.fn(async () => [] as string[]);
const set = vi.fn(async () => 'OK');
const removePendingContact = vi.fn();
const limit = vi.fn();

async function forget(target: string): Promise<Response> {
  const { POST } = await import('@/app/api/log/forget/route');
  return POST(askRequest({ requestId: target }, { url: 'http://localhost/api/log/forget' }));
}

function repositoryCalls(): number {
  return [del, mget, smembers, set, removePendingContact].reduce(
    (total, fn) => total + fn.mock.calls.length,
    0,
  );
}

describe('/api/log/forget contract against a fake repository', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    for (const fn of [del, mget, smembers, set, removePendingContact, limit]) fn.mockClear();
    limit.mockResolvedValue({ success: true });
    mget.mockImplementation(async (...keys: string[]) =>
      keys.map((key) =>
        key === TARGET_KEY ? { requestId: TARGET, conversationId: CONVERSATION } : null,
      ),
    );
    smembers.mockResolvedValue([]);
    vi.doMock('@/lib/redis/redis', () => ({
      getRedis: vi.fn(() => ({ del, mget, smembers, set })),
    }));
    vi.doMock('@/lib/server/client-ip', () => ({ getClientIp: vi.fn(() => '127.0.0.1') }));
    vi.doMock('@/lib/rate-limit/rate-limit', () => ({ getForgetLimit: vi.fn(() => ({ limit })) }));
    vi.doMock('@/features/contact/server/outbox', () => ({
      contactMessageKey: (id: string) => `contact:msg:${id}`,
      removePendingContact,
    }));
    vi.doMock('@/lib/server/ip-hash', () => ({ hashIp: vi.fn(async () => 'hashed-ip-test') }));
    vi.doMock('@/lib/log/log', () => ({
      log: { info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
    }));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('deletes the request and its conversation index through the repository on a real id', async () => {
    const res = await forget(TARGET);

    expect(res.status).toBe(STATUS_OK);
    expect(await res.json()).toMatchObject({ ok: true });
    const deleted = del.mock.calls.flat().map(String);
    expect(deleted).toContain(TARGET_KEY);
    expect(deleted).toContain(INDEX_KEY);
    expect(removePendingContact).toHaveBeenCalledWith(TARGET);
  });

  it('answers the smoke id with ok and touches no repository, so it proves no delete', async () => {
    const res = await forget(SMOKE_TARGET);

    expect(res.status).toBe(STATUS_OK);
    expect(await res.json()).toMatchObject({ ok: true });
    expect(repositoryCalls()).toBe(0);
  });

  it('refuses a rate-limited forget with a wait and deletes nothing', async () => {
    limit.mockResolvedValue({
      success: false,
      reset: NOW.getTime() + WAIT_SECONDS * MS_PER_SECOND,
    });
    const res = await forget(TARGET);

    expect(res.status).toBe(STATUS_TOO_MANY);
    expect(res.headers.get('Retry-After')).toBe(String(WAIT_SECONDS));
    expect(await res.json()).toMatchObject({ ok: false, error: { code: 'rate_limited' } });
    expect(repositoryCalls()).toBe(0);
  });

  it('refuses a rate-limited forget with no predicted wait, without a Retry-After header', async () => {
    limit.mockResolvedValue({ success: false });
    const res = await forget(TARGET);

    expect(res.status).toBe(STATUS_TOO_MANY);
    expect(res.headers.has('Retry-After')).toBe(false);
    expect(await res.json()).toMatchObject({ ok: false, error: { code: 'rate_limited' } });
    expect(repositoryCalls()).toBe(0);
  });
});
