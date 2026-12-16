import { beforeEach, describe, expect, it, vi } from 'vitest';

const incr = vi.hoisted(() => vi.fn());
const expire = vi.hoisted(() => vi.fn());
const exec = vi.hoisted(() => vi.fn(async () => [1, 1]));
const logError = vi.hoisted(() => vi.fn());

const logWarn = vi.hoisted(() => vi.fn());

vi.mock('@/lib/redis/redis', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/redis/redis')>()),
  getRedis: () => ({ pipeline: () => ({ incr, expire, exec }) }),
}));
vi.mock('@/lib/log/log', async () =>
  (await import('@/__tests__/helpers/modules')).logModule({ error: logError, warn: logWarn }),
);

describe('countAskGuardFinding', () => {
  beforeEach(() => {
    incr.mockClear();
    expire.mockClear();
    exec.mockReset();
    exec.mockResolvedValue([1, 1]);
    logError.mockClear();
    logWarn.mockClear();
  });

  it('adds to one counter per day and finding kind, with a TTL set once', async () => {
    const { countAskGuardFinding } = await import('./guard-count');
    await countAskGuardFinding('leak', new Date('2026-11-07T10:00:00Z'));

    expect(incr).toHaveBeenCalledWith('ask:guard:2026-11-07:leak');
    expect(expire).toHaveBeenCalledWith('ask:guard:2026-11-07:leak', 2_764_800, 'NX');
  });

  it('warns instead of logging an error when Redis is not configured', async () => {
    const { RedisNotConfiguredError } = await import('@/lib/redis/redis');
    exec.mockRejectedValue(new RedisNotConfiguredError());
    const { countAskGuardFinding } = await import('./guard-count');
    await expect(countAskGuardFinding('leak')).resolves.toBeUndefined();
    expect(logError).not.toHaveBeenCalled();
    expect(logWarn).toHaveBeenCalledTimes(1);
  });

  it('logs and carries on when Redis is down', async () => {
    exec.mockRejectedValue(new Error('Redis unavailable'));
    const { countAskGuardFinding } = await import('./guard-count');
    await expect(countAskGuardFinding('length')).resolves.toBeUndefined();
    expect(logError).toHaveBeenCalled();
  });

  it('logs the failure as name and message only, never the raw error object', async () => {
    const failure = Object.assign(new Error('Redis unavailable'), {
      command: ['SET', 'ask:log', 'canary-question-9d2c'],
    });
    exec.mockRejectedValue(failure);
    const { countAskGuardFinding } = await import('./guard-count');
    await countAskGuardFinding('leak');

    expect(
      logError,
      'a client error can carry the command it sent; serialising it writes request data to the log drain',
    ).toHaveBeenCalledWith('ask guard counter write failed', {
      kind: 'leak',
      error: { name: 'Error', message: 'Redis unavailable' },
    });
  });
});
