import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import { type LogSpy, spyOnLog } from '@/tests/support/log';

const RUN_AT = '2026-11-18T05:00:00.000Z';
const DAY = '2026-11-17';
const FINGERPRINT = 'a'.repeat(16);
const REQUEST_ID = 'rid-digest';

const send = vi.fn(
  async (): Promise<{ data: { id: string } | null; error: { message: string } | null }> => ({
    data: { id: 'mail-id' },
    error: null,
  }),
);

vi.mock('@upstash/redis', async () => {
  const { sharedFakeRedis } = await import('@/tests/support/fake-redis');
  return { Redis: { fromEnv: () => sharedFakeRedis } };
});
vi.mock('resend', async () => (await import('@/__tests__/helpers/modules')).resendModule(send));

async function run() {
  const { runErrorDigest } = await import('./digest-service');
  return runErrorDigest(REQUEST_ID);
}

const summary = {
  day: DAY,
  fingerprints: 1,
  flagged: 1,
  mailed: true,
  truncated: false,
};

describe('runErrorDigest', () => {
  let logs: LogSpy;

  beforeEach(async () => {
    vi.clearAllMocks();
    redis.recover();
    await redis.flushall();
    await redis.sadd(`errday:${DAY}`, `r1:${FINGERPRINT}`);
    await redis.set(`err:r1:${DAY}:${FINGERPRINT}`, { message: 'boom' });
    logs = spyOnLog();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(RUN_AT));
    vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://redis.test');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'test-token');
    vi.stubEnv('RESEND_API_KEY', 're_test_key');
  });

  afterEach(() => {
    logs.restore();
    vi.restoreAllMocks();
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it('mails when only the server cap was reached and names it', async () => {
    await redis.flushall();
    await redis.set(`errcapsrv:${DAY}`, 1);

    await run();

    expect(send).toHaveBeenCalledWith(
      expect.objectContaining({ text: expect.stringContaining('cap for server errors') }),
      expect.anything(),
    );
  });

  it('mails under one key per digested day and logs the summary', async () => {
    expect(await run()).toEqual({ ok: true, summary });
    expect(send).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      expect.objectContaining({ idempotencyKey: `error-digest-${DAY}` }),
    );
    expect(logs.info).toHaveBeenCalledWith(expect.stringContaining('completed'), {
      requestId: REQUEST_ID,
      ...summary,
    });
  });

  it('logs the provider error when the mail is refused', async () => {
    send.mockResolvedValueOnce({ data: null, error: { message: 'domain not verified' } });
    expect(await run()).toEqual({ ok: false, failure: 'mail_failed' });
    expect(logs.error).toHaveBeenCalledWith(expect.stringContaining('mail failed'), {
      requestId: REQUEST_ID,
      err: { message: 'domain not verified' },
    });
  });

  it('logs the storage error when the records cannot be read', async () => {
    const down = new Error('kv down');
    redis.failCommand('sscan', down);
    expect(await run()).toEqual({ ok: false, failure: 'storage_unavailable' });
    expect(logs.error).toHaveBeenCalledWith(expect.stringContaining('could not read'), {
      requestId: REQUEST_ID,
      err: down,
    });
  });

  it('still reports the mail as sent, and logs it, when the seen markers cannot be written', async () => {
    const down = new Error('kv read only');
    redis.failCommand('set', down);
    expect(await run()).toEqual({ ok: true, summary });
    expect(logs.error).toHaveBeenCalledWith(expect.stringContaining('could not mark'), {
      requestId: REQUEST_ID,
      err: down,
    });
  });

  it('warns with the day and the page cap when the day index is cut short', async () => {
    vi.spyOn(redis, 'sscan').mockResolvedValue(['1', []]);
    await run();
    expect(logs.warn).toHaveBeenCalledWith(expect.stringContaining('page cap'), {
      requestId: REQUEST_ID,
      day: DAY,
      maxPages: 50,
    });
  });
});
