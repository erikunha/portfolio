import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import * as redis from '@/lib/redis/redis';
import { spyOnLog } from '@/tests/support/log';
import { reportStaleCity } from './city-freshness';

const send = vi.hoisted(() => {
  delete process.env.RESEND_API_KEY;
  return vi.fn();
});

vi.mock('next/cache', () => ({ cacheLife: vi.fn() }));
vi.mock('resend', async () => (await import('@/__tests__/helpers/modules')).resendModule(send));

const TIME_LEFT_MS = 30_000;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-29T16:00:00Z'));
  const current = { since: '2025-12-21', until: '2026-12-20', repos: [], checks: [], items: [] };
  const get = async () => ({ current, previous: null });
  vi.spyOn(redis, 'getRedis').mockReturnValue({ get } as unknown as ReturnType<
    typeof redis.getRedis
  >);
});

afterEach(() => {
  vi.useRealTimers();
});

it('logs a stale city snapshot and sends nothing without a mail key', async () => {
  const log = spyOnLog();
  expect(await reportStaleCity('id', TIME_LEFT_MS)).toBe('unsent');
  expect(send).not.toHaveBeenCalled();
  expect(log.error).toHaveBeenCalled();
});
