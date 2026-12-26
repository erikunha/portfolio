import { Ratelimit } from '@upstash/ratelimit';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CONTACT_DISCARD,
  CONTACT_OUTBOX_MAX,
  discardContactMessageUnlessPending,
  enqueueContact,
  getContactFailures,
  getContactQueuedAt,
  getPendingContactIds,
  giveUpContact,
  recordContactFailure,
  saveContactMessage,
} from '@/features/contact/server/outbox';
import {
  FakeRedis,
  sharedFakeRedis as redis,
  UnsupportedScriptError,
} from '@/tests/support/fake-redis';

vi.mock('@/lib/redis/redis', async () =>
  (await import('@/tests/support/fake-redis')).fakeRedisModule(),
);

const RECEIVED_AT = '2026-01-01T00:00:00.000Z';
const MESSAGE = { name: 'n', email: 'e@x.dev', message: 'hi', receivedAt: RECEIVED_AT };
const DELAY_MS = 500;
const HANG_OBSERVED_MS = 60_000;
const WINDOW_LIMIT = 3;
const HOUR_MS = 3_600_000;
const MID_WINDOW = Date.parse('2026-01-01T00:30:00.000Z');

beforeEach(async () => {
  redis.recover();
  redis.clearCalls();
  await redis.flushall();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('FakeRedis command log', () => {
  it('records each command with its arguments and options in call order', async () => {
    await redis.set('k', 'v', { ex: 5, nx: true });
    await redis.get('k');
    await redis.pipeline().incr('n').exec();
    expect(redis.calls).toEqual([
      { command: 'set', args: ['k', 'v', { ex: 5, nx: true }] },
      { command: 'get', args: ['k'] },
      { command: 'incr', args: ['n'] },
    ]);
    expect(redis.callsOf('get')).toEqual([{ command: 'get', args: ['k'] }]);
    redis.clearCalls();
    expect(redis.calls).toEqual([]);
  });

  it('keeps a call in the log when the command fails', async () => {
    redis.failCommand('get', new Error('down'));
    await expect(redis.get('k')).rejects.toThrow('down');
    expect(redis.callsOf('get')).toHaveLength(1);
  });
});

describe('FakeRedis hung and delayed commands', () => {
  it('never settles a hung command and leaves its write undone', async () => {
    vi.useFakeTimers();
    redis.hangCommand('set');
    let settled = false;
    void redis.set('k', 'v').then(() => {
      settled = true;
    });
    await vi.advanceTimersByTimeAsync(HANG_OBSERVED_MS);
    expect(settled).toBe(false);
    expect(await redis.get('k')).toBeNull();
  });

  it('settles a delayed command only after its delay on the fake clock', async () => {
    vi.useFakeTimers();
    redis.delayCommand('get', DELAY_MS);
    await redis.set('k', 'v');
    let value: unknown = 'pending';
    void redis.get('k').then((read) => {
      value = read;
    });
    await vi.advanceTimersByTimeAsync(DELAY_MS - 1);
    expect(value).toBe('pending');
    await vi.advanceTimersByTimeAsync(1);
    expect(value).toBe('v');
  });

  it('clears hangs and delays on recover', async () => {
    redis.hangCommand('get');
    redis.delayCommand('set', DELAY_MS);
    redis.recover();
    await redis.set('k', 'v');
    expect(await redis.get('k')).toBe('v');
  });
});

describe('FakeRedis scripts', () => {
  it('rejects a script it cannot recognize and names its first line', async () => {
    await expect(redis.eval('return 1', [], [])).rejects.toBeInstanceOf(UnsupportedScriptError);
    await expect(redis.eval('return 1', [], [])).rejects.toThrow('return 1');
  });

  it('runs a loaded script by its sha and refuses an unknown sha', async () => {
    const script = "redis.call('DEL', KEYS[2])\nZSCORE";
    await expect(redis.evalsha('0'.repeat(40), [], [])).rejects.toThrow('NOSCRIPT');
    await expect(redis.eval(script, ['o', 'm'], ['id'])).resolves.toBe(1);
  });

  it('serves a fixed window limit with the success and remaining the algorithm defines', async () => {
    const limiter = new Ratelimit({
      redis: redis as never,
      limiter: Ratelimit.fixedWindow(WINDOW_LIMIT, '1 h'),
      prefix: 'rl:test',
    });
    const results = [];
    for (let call = 0; call < WINDOW_LIMIT + 1; call += 1) results.push(await limiter.limit('ip'));
    expect(results.map(({ success }) => success)).toEqual([true, true, true, false]);
    expect(results.map(({ remaining }) => remaining)).toEqual([2, 1, 0, 0]);
  });

  it('weighs the previous sliding window by how far the clock is into the current one', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(MID_WINDOW);
    const limiter = new Ratelimit({
      redis: redis as never,
      limiter: Ratelimit.slidingWindow(WINDOW_LIMIT, '1 h'),
      prefix: 'rl:slide',
    });
    for (let call = 0; call < WINDOW_LIMIT; call += 1) {
      expect((await limiter.limit('ip')).success).toBe(true);
    }
    expect(await limiter.limit('ip')).toMatchObject({ success: false, remaining: 0 });
    vi.setSystemTime(MID_WINDOW + HOUR_MS);
    expect(await limiter.limit('ip')).toMatchObject({ success: true, remaining: 1 });
    vi.setSystemTime(MID_WINDOW + 3 * HOUR_MS);
    expect(await limiter.limit('ip')).toMatchObject({ success: true, remaining: 2 });
  });

  it('expires a limit counter after its window', async () => {
    vi.useFakeTimers();
    const limiter = new Ratelimit({
      redis: redis as never,
      limiter: Ratelimit.fixedWindow(1, '1 m'),
      prefix: 'rl:expire',
    });
    expect((await limiter.limit('ip')).success).toBe(true);
    expect((await limiter.limit('ip')).success).toBe(false);
    vi.advanceTimersByTime(60_000);
    expect((await limiter.limit('ip')).success).toBe(true);
  });
});

describe('FakeRedis serving the contact outbox scripts', () => {
  it('refuses admission of a message that is not stored', async () => {
    await expect(enqueueContact('m1', RECEIVED_AT)).rejects.toThrow('not stored');
  });

  it('admits a stored message once, then reports it already pending', async () => {
    await saveContactMessage('m1', MESSAGE);
    expect(await enqueueContact('m1', RECEIVED_AT)).toBe(true);
    expect(await enqueueContact('m1', RECEIVED_AT)).toBe(true);
    expect(await getPendingContactIds()).toEqual(['m1']);
    expect(await getContactQueuedAt('m1')).toBe(Date.parse(RECEIVED_AT) + 1);
    expect(await getContactFailures('m1')).toBe(0);
  });

  it('refuses admission when the outbox is full', async () => {
    for (let index = 0; index < CONTACT_OUTBOX_MAX; index += 1) {
      await saveContactMessage(`m${index}`, MESSAGE);
      await enqueueContact(`m${index}`, RECEIVED_AT);
    }
    await saveContactMessage('extra', MESSAGE);
    expect(await enqueueContact('extra', RECEIVED_AT)).toBe(false);
  });

  it('changes an entry only while it still has the score that was read', async () => {
    await redis.zadd('contact:outbox', { score: 5, member: 'm1' });

    expect(await recordContactFailure('m1', 4)).toBe(false);
    expect(await recordContactFailure('m1', 5)).toBe(true);
    expect(await redis.hget('contact:outbox:attempts', 'm1')).toBe(1);
    expect(await giveUpContact('m1', 4)).toBe(false);
    expect(await giveUpContact('m1', 5)).toBe(true);
    expect(await redis.zscore('contact:outbox', 'm1')).toBeNull();
    expect(await redis.hget('contact:outbox:attempts', 'm1')).toBeNull();
    expect(await redis.zscore('contact:outbox:gave-up', 'm1')).not.toBeNull();
  });

  it('discards a message unless it is pending', async () => {
    await saveContactMessage('m1', MESSAGE);
    await enqueueContact('m1', RECEIVED_AT);
    expect(await discardContactMessageUnlessPending('m1')).toBe(CONTACT_DISCARD.pending);
    expect(await redis.exists('contact:msg:m1')).toBe(1);
    await redis.zrem('contact:outbox', 'm1');
    expect(await discardContactMessageUnlessPending('m1')).toBe(CONTACT_DISCARD.discarded);
    expect(await redis.exists('contact:msg:m1')).toBe(0);
  });
});

describe('FakeRedis as a standalone instance', () => {
  it('keeps its own log apart from the shared instance', async () => {
    const own = new FakeRedis();
    await own.ping();
    expect(own.callsOf('ping')).toHaveLength(1);
    expect(redis.callsOf('ping')).toHaveLength(0);
  });
});
