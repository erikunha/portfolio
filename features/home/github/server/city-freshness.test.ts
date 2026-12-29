import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { windowStart } from '@/features/home/github/model/city-record';
import * as redis from '@/lib/redis/redis';
import committed from '@/public/city.json';
import { spyOnLog } from '@/tests/support/log';
import { reportStaleCity } from './city-freshness';

const send = vi.hoisted(() =>
  vi.fn(async (): Promise<{ error: { message: string } | null }> => ({ error: null })),
);

vi.hoisted(() => {
  process.env.RESEND_API_KEY = 'key-for-tests';
});

vi.mock('next/cache', () => ({ cacheLife: vi.fn() }));
vi.mock('resend', async () => (await import('@/__tests__/helpers/modules')).resendModule(send));

const CHECKED_AT = '2026-12-29T16:00:00Z';
const TIME_LEFT_MS = 30_000;
const HOUR_MS = 3_600_000;
const DAY_MAIL = `city-stale-${CHECKED_AT.slice(0, 'YYYY-MM-DD'.length)}`;
const NIGHT_CHECK = '2026-12-29T04:00:00Z';
const get = vi.fn();
let log: ReturnType<typeof spyOnLog>;

const published = (until: string) => ({
  current: { since: windowStart(until), until, repos: [], checks: [], items: [] },
  previous: null,
});

const mail = () => (send.mock.calls[0] as unknown as [{ subject: string; text: string }])[0];

describe('the age of the published city snapshot', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(CHECKED_AT));
    send.mockClear();
    get.mockReset();
    vi.spyOn(redis, 'getRedis').mockReturnValue({ get } as unknown as ReturnType<
      typeof redis.getRedis
    >);
    log = spyOnLog();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('says nothing when the day before has arrived', async () => {
    get.mockResolvedValue(published('2026-12-28'));
    expect(await reportStaleCity('id', TIME_LEFT_MS)).toBe('fresh');
    expect(send).not.toHaveBeenCalled();
    expect(get).toHaveBeenCalledWith('city:snapshot');
  });

  it('waits at the night check for a refresh that is only late', async () => {
    vi.setSystemTime(new Date(NIGHT_CHECK));
    get.mockResolvedValue(published('2026-12-27'));
    expect(await reportStaleCity('id', TIME_LEFT_MS)).toBe('fresh');
    expect(send).not.toHaveBeenCalled();
  });

  it('mails the owner the same day a run never started', async () => {
    get.mockResolvedValue(published('2026-12-27'));
    expect(await reportStaleCity('id', TIME_LEFT_MS)).toBe('mailed');
    expect(mail().subject).toContain('city snapshot');
    expect(mail().text).toContain('2026-12-27');
  });

  it.each([
    ['holds another shape', { current: { until: '2026-12-28', repos: [], items: [] } }],
    ['holds no current value', { previous: null }],
    ['holds false', false],
    ['holds zero', 0],
    ['holds an empty string', ''],
  ])('mails when the key %s', async (_name, stored) => {
    vi.setSystemTime(Date.parse(`${committed.until}T24:00:00-03:00`) + 12 * HOUR_MS);
    get.mockResolvedValue(stored);
    expect(await reportStaleCity('id', TIME_LEFT_MS)).toBe('mailed');
    expect(mail().text).toContain('cannot be read');
  });

  it('sends nothing and logs it when the key cannot be reached', async () => {
    get.mockRejectedValue(new Error('down'));
    expect(await reportStaleCity('id', TIME_LEFT_MS)).toBe('unknown');
    expect(send).not.toHaveBeenCalled();
    expect(log.info).toHaveBeenCalled();
  });

  it.each([
    [12, 'fresh', 0],
    [72, 'mailed', 1],
  ])(
    'measures a key never written against the committed file, %d hours on',
    async (hours, outcome, mails) => {
      vi.setSystemTime(Date.parse(`${committed.until}T24:00:00-03:00`) + hours * HOUR_MS);
      get.mockResolvedValue(null);
      expect(await reportStaleCity('id', TIME_LEFT_MS)).toBe(outcome);
      expect(send).toHaveBeenCalledTimes(mails);
      if (mails) expect(mail().text).toContain('No city snapshot is published');
    },
  );

  it('sends at most one mail a day, under one key', async () => {
    get.mockResolvedValue(published('2026-12-20'));
    await reportStaleCity('id', TIME_LEFT_MS);
    expect(send).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ idempotencyKey: DAY_MAIL }),
    );
  });

  it('skips the check when the run has no time left for it', async () => {
    get.mockResolvedValue(published('2026-12-20'));
    expect(await reportStaleCity('id', 7_999)).toBe('skipped');
    expect(get).not.toHaveBeenCalled();
    expect(log.warn).toHaveBeenCalled();
  });

  it('reports a mail that fails', async () => {
    send.mockResolvedValueOnce({ error: { message: 'refused' } });
    get.mockResolvedValue(published('2026-12-20'));
    expect(await reportStaleCity('id', TIME_LEFT_MS)).toBe('mail_failed');
    expect(log.error).toHaveBeenCalled();
  });
});
