import 'server-only';
import { log } from '@/lib/log/log';
import { getRedis } from '@/lib/redis/redis';
import { HOURS_PER_DAY, MS_PER_HOUR, SECONDS_PER_HOUR } from '@/lib/time/time';

export const JOB = {
  psiRefresh: 'psi-refresh',
  contactRetry: 'contact-retry',
  errorDigest: 'error-digest',
} as const;
type Job = (typeof JOB)[keyof typeof JOB];

interface JobStatus {
  lastSuccessAt: string | null;
  overdue: boolean | null;
}

type JobRuns = Partial<Record<Job, unknown>>;

const HOURS_BETWEEN_TWICE_DAILY_RUNS = 12;
const HOURS_BETWEEN_RUNS: Record<Job, number> = {
  [JOB.psiRefresh]: HOURS_PER_DAY,
  [JOB.contactRetry]: HOURS_BETWEEN_TWICE_DAILY_RUNS,
  [JOB.errorDigest]: HOURS_PER_DAY,
};
const SCHEDULE_GRACE_HOURS = 2;
const RUN_RETENTION_DAYS = 30;
const RUN_TTL_SECONDS = SECONDS_PER_HOUR * HOURS_PER_DAY * RUN_RETENTION_DAYS;
const UNKNOWN_STATUS: JobStatus = { lastSuccessAt: null, overdue: null };

const runKey = (job: Job) => `meta:job-run:${job}`;

export async function recordJobRun(job: Job): Promise<void> {
  try {
    await getRedis().set(runKey(job), new Date().toISOString(), { ex: RUN_TTL_SECONDS });
  } catch (err) {
    log.error('job run could not be recorded', { job, err });
  }
}

export async function readJobRuns(): Promise<JobRuns> {
  const jobs = Object.values(JOB);
  const stored = await getRedis().mget<unknown[]>(...jobs.map(runKey));
  return Object.fromEntries(jobs.map((job, index) => [job, stored[index]]));
}

function jobStatus(job: Job, stored: unknown, now: number): JobStatus {
  const ranAt = typeof stored === 'string' ? Date.parse(stored) : Number.NaN;
  if (Number.isNaN(ranAt)) return UNKNOWN_STATUS;
  const limit = (HOURS_BETWEEN_RUNS[job] + SCHEDULE_GRACE_HOURS) * MS_PER_HOUR;
  return { lastSuccessAt: new Date(ranAt).toISOString(), overdue: now - ranAt > limit };
}

export function jobStatuses(runs: JobRuns, now: number): Record<Job, JobStatus> {
  return {
    [JOB.psiRefresh]: jobStatus(JOB.psiRefresh, runs[JOB.psiRefresh], now),
    [JOB.contactRetry]: jobStatus(JOB.contactRetry, runs[JOB.contactRetry], now),
    [JOB.errorDigest]: jobStatus(JOB.errorDigest, runs[JOB.errorDigest], now),
  };
}
