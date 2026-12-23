import { createHash } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askRequest } from '@/features/ask/testing/ask-route';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import type { LogSpy } from '@/tests/support/log';

vi.mock('@/lib/redis/redis', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/redis/redis')>()),
  ...(await import('@/tests/support/fake-redis')).fakeRedisModule(redis),
}));

const QUESTION = 'What does Erik build?';
const VISITOR = '203.0.113.9';
const SALT = 'test-deploy-salt';
let logs: LogSpy;

function ask() {
  return askRequest({ question: QUESTION }, { headers: { 'x-vercel-forwarded-for': VISITOR } });
}

describe('ask context identity for visitors whose IP hash is unavailable', () => {
  beforeEach(async () => {
    vi.resetModules();
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('DEPLOY_SALT', '');
    vi.stubEnv('ASK_ENABLED', 'true');
    redis.recover();
    await redis.flushall();
    await redis.set('meta:deploy-salt', SALT);
    redis.clearCalls();
    logs = (await import('@/tests/support/log')).spyOnLog();
  });

  afterEach(() => {
    logs.restore();
    redis.recover();
    vi.unstubAllEnvs();
  });

  it('carries a null identity in the context of an unhashed visitor', async () => {
    redis.failCommand('get', new Error('salt unavailable'));
    const { preflightAsk } = await import('@/features/ask/server/preflight');

    const result = await preflightAsk(ask());

    expect(result.ok).toBe(true);
    if (result.ok) expect(result.context.ipHash).toBeNull();
  });

  it('carries the hash in the context of a hashed visitor', async () => {
    const { preflightAsk } = await import('@/features/ask/server/preflight');

    const result = await preflightAsk(ask());

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.context.ipHash).toBe(
        createHash('sha256')
          .update(VISITOR + SALT)
          .digest('hex')
          .slice(0, 16),
      );
    }
  });

  it('issues no DEL when an unhashed visitor reservation is abandoned', async () => {
    redis.failCommand('get', new Error('salt unavailable'));
    const { preflightAsk } = await import('@/features/ask/server/preflight');
    const { abandonReservation } = await import('@/features/ask/server/budget');

    const result = await preflightAsk(ask());
    if (!result.ok) throw new Error('preflight refused');
    await abandonReservation(result.context);

    expect(redis.callsOf('del')).toEqual([]);
    redis.recover();
    expect(await redis.get(result.context.budgetKey)).toBe(0);
    expect(await redis.get(result.context.dailyKey)).toBe(0);
  });
});
