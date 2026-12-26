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

const hash = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 16);

function lockKey(visitor: string) {
  return `ask:dedup:${hash(visitor + SALT)}:${hash(QUESTION)}`;
}

function lockWrites() {
  return redis
    .callsOf('set')
    .map(({ args }) => String(args[0]))
    .filter((key) => key.startsWith('ask:dedup:'));
}

function failSalt() {
  redis.failCommand('get', new Error('salt unavailable'));
}

async function exhaustMonth() {
  const { getBudgetKey } = await import('@/features/ask/server/budget');
  await redis.set(getBudgetKey(), EXHAUSTED_MONTH);
}

describe('preflightAsk dedup lock while the shared salt cannot be read', () => {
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

  it('gives each visitor a lock of its own under an instance salt', async () => {
    failSalt();
    const { preflightAsk } = await import('@/features/ask/server/preflight');

    const first = await preflightAsk(ask(VISITOR_A));
    const second = await preflightAsk(ask(VISITOR_B));

    expect([first.ok, second.ok]).toEqual([true, true]);
    expect(new Set(lockWrites()).size).toBe(2);
    expect(lockWrites()).not.toContain(lockKey(VISITOR_A));
  });

  it('refuses the same visitor repeating a question', async () => {
    failSalt();
    const { preflightAsk } = await import('@/features/ask/server/preflight');

    await preflightAsk(ask(VISITOR_A));
    const repeat = await preflightAsk(ask(VISITOR_A));

    expect(repeat.ok).toBe(false);
    if (!repeat.ok) expect(repeat.response.status).toBe(DUPLICATE_STATUS);
  });

  it('still refuses a visitor with the shared salt who repeats a question', async () => {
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

  it('never logs the visitor address', async () => {
    failSalt();
    const { preflightAsk } = await import('@/features/ask/server/preflight');

    await preflightAsk(ask(VISITOR_A));

    const allLogged = JSON.stringify([
      ...logs.error.mock.calls,
      ...logs.info.mock.calls,
      ...logs.warn.mock.calls,
    ]);
    expect(allLogged).not.toContain(VISITOR_A);
  });

  it.each([
    ['an instance salt', failSalt],
    ['the shared salt', () => undefined],
  ])('budgets and releases the lock under %s when the budget refuses', async (_label, outage) => {
    await exhaustMonth();
    outage();
    const { preflightAsk } = await import('@/features/ask/server/preflight');

    const result = await preflightAsk(ask(VISITOR_A));

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.response.status).toBe(BUDGET_STATUS);
    expect(lockWrites()).toHaveLength(1);
    expect(await redis.exists(lockWrites()[0] ?? '')).toBe(0);
  });
});
