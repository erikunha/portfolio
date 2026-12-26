import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockGet = vi.fn<() => Promise<string | null>>();
const mockSet = vi.fn<() => Promise<string | null>>();

vi.mock('@upstash/redis', () => ({
  Redis: {
    fromEnv: vi.fn(() => ({
      get: mockGet,
      set: mockSet,
    })),
  },
}));

vi.mock('@upstash/ratelimit', () => {
  // biome-ignore lint/suspicious/noEmptyBlockStatements: `new Ratelimit()` needs a constructor, and the stub is never read, so an empty body is the whole stub
  function Ratelimit() {}
  Ratelimit.slidingWindow = () => ({});
  return { Ratelimit };
});

const HASH = /^[0-9a-f]{16}$/;
const SHARED = 'shared-salt-value';

describe('hashIp: production Upstash salt resolution', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://redis.test');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'test-token');
    delete process.env.DEPLOY_SALT;
    vi.stubEnv('NODE_ENV', 'production');
    mockGet.mockReset();
    mockSet.mockReset();
  });

  afterEach(() => {
    delete process.env.DEPLOY_SALT;
    vi.unstubAllEnvs();
  });

  it('uses salt from Redis when the key already exists', async () => {
    mockGet.mockResolvedValueOnce('existing-salt-abc123');

    const { hashIp } = await import('@/lib/server/ip-hash');
    const result = await hashIp('1.1.1.1');

    expect(result).toHaveLength(16);
    expect(result).toMatch(/^[0-9a-f]{16}$/);
    expect(mockGet).toHaveBeenCalledWith('meta:deploy-salt');
  });

  it('generates a new salt when the key does not exist and SETNX succeeds', async () => {
    mockGet.mockResolvedValueOnce(null);
    mockSet.mockResolvedValueOnce('OK');

    const { hashIp } = await import('@/lib/server/ip-hash');
    const result = await hashIp('2.2.2.2');

    expect(result).toHaveLength(16);
    expect(result).toMatch(/^[0-9a-f]{16}$/);
    expect(mockSet).toHaveBeenCalledWith('meta:deploy-salt', expect.any(String), { nx: true });
  });

  it('reads the winner salt when SETNX loses the race', async () => {
    mockGet.mockResolvedValueOnce(null).mockResolvedValueOnce('winner-salt-xyz');
    mockSet.mockResolvedValueOnce(null);

    const { hashIp } = await import('@/lib/server/ip-hash');
    const result = await hashIp('3.3.3.3');

    expect(result).toHaveLength(16);
    expect(result).toMatch(/^[0-9a-f]{16}$/);
  });

  it('falls back to an instance salt when the store does not keep the salt', async () => {
    mockGet.mockResolvedValue(null);
    mockSet.mockResolvedValue(null);

    const { hashIp } = await import('@/lib/server/ip-hash');

    expect(await hashIp('4.4.4.4')).toMatch(HASH);
  });
});

describe('hashIp: the shared salt is out of reach', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://redis.test');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'test-token');
    delete process.env.DEPLOY_SALT;
    vi.stubEnv('NODE_ENV', 'production');
    mockGet.mockReset();
    mockSet.mockReset();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: 0 });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  const sharedHash = async (ip: string) => {
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${ip}${SHARED}`));
    return Buffer.from(bytes).toString('hex').slice(0, 16);
  };

  it('answers with an instance salt when the read fails', async () => {
    mockGet.mockRejectedValue(new Error('store down'));
    const { hashIp } = await import('@/lib/server/ip-hash');

    const first = await hashIp('5.5.5.5');

    expect(first).toMatch(HASH);
    expect(await hashIp('5.5.5.5')).toBe(first);
  });

  it('draws a different instance salt in every instance', async () => {
    mockGet.mockRejectedValue(new Error('store down'));
    const first = await (await import('@/lib/server/ip-hash')).hashIp('6.6.6.6');
    vi.resetModules();
    const second = await (await import('@/lib/server/ip-hash')).hashIp('6.6.6.6');

    expect(second).not.toBe(first);
  });

  it('waits half a second for a silent store and no longer', async () => {
    mockGet.mockReturnValue(new Promise(() => undefined));
    const { hashIp } = await import('@/lib/server/ip-hash');
    let hash: string | undefined;
    void hashIp('7.7.7.7').then((value) => {
      hash = value;
    });

    await vi.advanceTimersByTimeAsync(499);
    expect(hash).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    await vi.waitFor(() => expect(hash).toMatch(HASH));
  });

  it('moves to the shared salt once a later read succeeds, without a second read before the pause ends', async () => {
    mockGet.mockRejectedValueOnce(new Error('store down')).mockResolvedValue(SHARED);
    const { hashIp } = await import('@/lib/server/ip-hash');
    const fallback = await hashIp('8.8.8.8');

    await vi.advanceTimersByTimeAsync(29_999);
    expect(await hashIp('8.8.8.8')).toBe(fallback);
    expect(mockGet).toHaveBeenCalledOnce();

    await vi.advanceTimersByTimeAsync(1);
    await hashIp('8.8.8.8');
    await vi.waitFor(async () => expect(await hashIp('8.8.8.8')).toBe(await sharedHash('8.8.8.8')));
  });
});
