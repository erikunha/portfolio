import { describe, expect, it } from 'vitest';
import { createFallbackLimiter } from '@/lib/server/fallback-limit';
import type { RateLimitIdentifier } from '@/lib/server/rate-limit-key';

const WINDOW_MS = 1000;
const START = 50_000;

const A = 'aaaaaaaaaaaaaaaa' as RateLimitIdentifier;
const B = 'bbbbbbbbbbbbbbbb' as RateLimitIdentifier;
const C = 'cccccccccccccccc' as RateLimitIdentifier;

function setup({ limit = 3, maxKeys = 10 } = {}) {
  let elapsed = 0;
  const limiter = createFallbackLimiter({
    limit,
    maxKeys,
    windowMs: WINDOW_MS,
    now: () => START + elapsed,
  });
  const hit = async (key: RateLimitIdentifier, at = elapsed) => {
    elapsed = at;
    return limiter.limit(key);
  };
  const allowed = async (key: RateLimitIdentifier, at?: number) => (await hit(key, at)).success;
  return { hit, allowed };
}

describe('createFallbackLimiter', () => {
  it('refuses request N+1 inside the window and says when a slot frees', async () => {
    const { hit, allowed } = setup();
    expect([await allowed(A, 0), await allowed(A, 10), await allowed(A, 20)]).toEqual([
      true,
      true,
      true,
    ]);
    expect(await hit(A, 30)).toEqual({ success: false, reset: START + WINDOW_MS });
  });

  it('allows again once the window has passed, however often it was refused', async () => {
    const { allowed } = setup();
    for (let i = 0; i < 3; i += 1) await allowed(A, 0);
    for (let i = 0; i < 5; i += 1) expect(await allowed(A, WINDOW_MS - 1)).toBe(false);
    expect(await allowed(A, WINDOW_MS)).toBe(true);
  });

  it('slides the window, so a slot frees only as its own request ages out', async () => {
    const { hit, allowed } = setup();
    await allowed(A, 0);
    await allowed(A, 600);
    await allowed(A, 900);
    expect(await allowed(A, WINDOW_MS)).toBe(true);
    expect(await hit(A, WINDOW_MS + 1)).toEqual({ success: false, reset: START + 600 + WINDOW_MS });
  });

  it('counts each key on its own', async () => {
    const { allowed } = setup({ limit: 1 });
    expect(await allowed(A)).toBe(true);
    expect(await allowed(A)).toBe(false);
    expect(await allowed(B)).toBe(true);
  });

  it('holds no more than maxKeys keys and drops only the one it must', async () => {
    const { allowed } = setup({ limit: 1, maxKeys: 2 });
    await allowed(A);
    await allowed(B);
    await allowed(C);
    expect(await allowed(B)).toBe(false);
    expect(await allowed(C)).toBe(false);
    expect(await allowed(A)).toBe(true);
  });

  it('drops the least recently seen key, counting a refused request as seen', async () => {
    const { allowed } = setup({ limit: 1, maxKeys: 2 });
    await allowed(A);
    await allowed(B);
    await allowed(A);
    await allowed(C);
    expect(await allowed(A)).toBe(false);
    expect(await allowed(B)).toBe(true);
  });
});
