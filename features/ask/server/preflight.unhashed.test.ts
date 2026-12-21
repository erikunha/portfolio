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
const VISITOR_A = '203.0.113.9';
const VISITOR_B = '203.0.113.10';
const SALT = 'test-deploy-salt';
const BUDGET_STATUS = 503;
const DUPLICATE_STATUS = 429;
const EXHAUSTED_MONTH = 1_000_000_000_000;
let logs: LogSpy;

function ask(visitor: string) {
  return askRequest({ question: QUESTION }, { headers: { 'x-vercel-forwarded-for': visitor } });
}

function lockKey(visitor: string) {
  const hash = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 16);
  return `ask:dedup:${hash(visitor + SALT)}:${hash(QUESTION)}`;
}

function lockWrites() {
  return redis.callsOf('set').filter(({ args }) => String(args[0]).startsWith('ask:dedup:'));
}

function failSalt() {
  redis.failCommand('get', new Error('salt unavailable'));
}

async function exhaustMonth() {
  const { getBudgetKey } = await import('@/features/ask/server/budget');
  await redis.set(getBudgetKey(), EXHAUSTED_MONTH);
}

describe('preflightAsk dedup lock for visitors whose IP hash is unavailable', () => {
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

  it('admits two different visitors with failed hashes asking the same question', async () => {
    failSalt();
    const { preflightAsk } = await import('@/features/ask/server/preflight');

    const first = await preflightAsk(ask(VISITOR_A));
    const second = await preflightAsk(ask(VISITOR_B));

    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    expect(lockWrites()).toEqual([]);
  });

  it('still refuses a visitor with a working hash who repeats a question', async () => {
    const { preflightAsk } = await import('@/features/ask/server/preflight');

    const first = await preflightAsk(ask(VISITOR_A));
    const repeat = await preflightAsk(ask(VISITOR_A));
    const other = await preflightAsk(ask(VISITOR_B));

    expect(first.ok).toBe(true);
    expect(repeat.ok).toBe(false);
    if (!repeat.ok) expect(repeat.response.status).toBe(DUPLICATE_STATUS);
    expect(other.ok).toBe(true);
    expect(await redis.exists(lockKey(VISITOR_A))).toBe(1);
    expect(await redis.exists(lockKey(VISITOR_B))).toBe(1);
  });

  it('does not block a hashed visitor behind an unhashed visitor asking the same question', async () => {
    failSalt();
    const { preflightAsk } = await import('@/features/ask/server/preflight');

    const unhashed = await preflightAsk(ask(VISITOR_A));
    redis.recover();
    const hashed = await preflightAsk(ask(VISITOR_B));

    expect(unhashed.ok).toBe(true);
    expect(hashed.ok).toBe(true);
    expect(await redis.exists(lockKey(VISITOR_B))).toBe(1);
  });

  it('logs the failed hash once per request and never the visitor address', async () => {
    failSalt();
    const { preflightAsk } = await import('@/features/ask/server/preflight');

    await preflightAsk(ask(VISITOR_A));

    const hashFailures = logs.error.mock.calls.filter(([message]) =>
      String(message).includes('ip hash unavailable'),
    );
    expect(hashFailures).toHaveLength(1);
    const allLogged = JSON.stringify([
      ...logs.error.mock.calls,
      ...logs.info.mock.calls,
      ...logs.warn.mock.calls,
    ]);
    expect(allLogged).not.toContain(VISITOR_A);
  });

  it('takes no lock and releases none when the budget refuses an unhashed visitor', async () => {
    await exhaustMonth();
    failSalt();
    const { preflightAsk } = await import('@/features/ask/server/preflight');

    const result = await preflightAsk(ask(VISITOR_A));

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.response.status).toBe(BUDGET_STATUS);
    expect(lockWrites()).toEqual([]);
    expect(redis.callsOf('del')).toEqual([]);
  });

  it('releases the lock of a hashed visitor when the budget refuses', async () => {
    await exhaustMonth();
    const { preflightAsk } = await import('@/features/ask/server/preflight');

    const result = await preflightAsk(ask(VISITOR_A));

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.response.status).toBe(BUDGET_STATUS);
    expect(lockWrites()).toHaveLength(1);
    expect(await redis.exists(lockKey(VISITOR_A))).toBe(0);
  });
});
