import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MS_PER_HOUR, MS_PER_SECOND, SECONDS_PER_HOUR } from '@/lib/time/time';
import { sharedFakeRedis as redis } from '@/tests/support/fake-redis';
import vercel from '@/vercel.json';
import { JOB, jobStatuses, readJobRuns, recordJobRun } from './job-runs';

vi.mock('@upstash/redis', async () => {
  const { sharedFakeRedis } = await import('@/tests/support/fake-redis');
  return { Redis: { fromEnv: () => sharedFakeRedis } };
});

const NOW = Date.parse('2026-12-23T12:00:00.000Z');
const GRACE_HOURS = 2;
const HOURS_PER_DAY = 24;
const RETENTION_SECONDS = 30 * HOURS_PER_DAY * SECONDS_PER_HOUR;
const JOBS = Object.values(JOB);

const longestGapHours = (job: string) => {
  const hours = vercel.crons
    .filter(({ path }) => path === `/api/${job}`)
    .map(({ schedule }) => Number(schedule.split(' ')[1]))
    .sort((a, b) => a - b);
  const next = [...hours.slice(1), (hours[0] ?? 0) + HOURS_PER_DAY];
  return Math.max(...hours.map((hour, index) => (next[index] ?? 0) - hour));
};

const statusAfter = (job: (typeof JOBS)[number], elapsedMs: number) =>
  jobStatuses({ [job]: new Date(NOW - elapsedMs).toISOString() }, NOW)[job];

describe('scheduled job records', () => {
  beforeEach(async () => {
    vi.stubEnv('UPSTASH_REDIS_REST_URL', 'https://redis.example');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', 'token-for-tests');
    redis.recover();
    await redis.flushall();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it('knows every job the deployment schedules, and no other', () => {
    const scheduled = new Set(vercel.crons.map(({ path }) => path.replace('/api/', '')));

    expect([...scheduled].sort()).toEqual([...JOBS].sort());
  });

  it.each(JOBS)('calls %s overdue only past its scheduled gap and the grace', (job) => {
    const limit = (longestGapHours(job) + GRACE_HOURS) * MS_PER_HOUR;

    expect(statusAfter(job, limit).overdue).toBe(false);
    expect(statusAfter(job, limit + 1).overdue).toBe(true);
  });

  it.each([
    ['no record', null],
    ['a record that is not a time', 'private text'],
    ['a bare number that would parse as a year', 2026],
  ])('answers unknown for %s without repeating it', (_label, stored) => {
    expect(jobStatuses({ [JOB.errorDigest]: stored }, NOW)[JOB.errorDigest]).toEqual({
      lastSuccessAt: null,
      overdue: null,
    });
  });

  it('keeps a record well past the point where the job turns overdue, then lets it go', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    await recordJobRun(JOB.psiRefresh);

    vi.setSystemTime(NOW + (RETENTION_SECONDS - 1) * MS_PER_SECOND);
    expect(jobStatuses(await readJobRuns(), Date.now())[JOB.psiRefresh].overdue).toBe(true);
    vi.setSystemTime(NOW + RETENTION_SECONDS * MS_PER_SECOND);
    expect(jobStatuses(await readJobRuns(), Date.now())[JOB.psiRefresh].overdue).toBeNull();
  });
});
