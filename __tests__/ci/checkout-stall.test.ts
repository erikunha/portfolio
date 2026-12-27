import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const WORKFLOWS_WITH_A_REQUIRED_CHECK = ['ci.yml', 'ai-eval.yml', 'codeql.yml'];
const CHECKOUT_ACTION = 'actions/checkout@';
const LIMIT_VARIABLE = 'GIT_HTTP_LOW_SPEED_LIMIT';
const TIME_VARIABLE = 'GIT_HTTP_LOW_SPEED_TIME';
const ALMOST_NOTHING_BYTES_PER_SECOND = 1000;
const STALL_SECONDS = 30;
const CHECKOUT_FETCH_ATTEMPTS = 3;
const CHECKOUT_LONGEST_WAIT_SECONDS = 20;
const STALLED_EVERY_TIME_SECONDS =
  CHECKOUT_FETCH_ATTEMPTS * STALL_SECONDS +
  (CHECKOUT_FETCH_ATTEMPTS - 1) * CHECKOUT_LONGEST_WAIT_SECONDS;
const SECONDS_PER_MINUTE = 60;

type Environment = Record<string, string | number>;

interface Job {
  env?: Environment;
  'timeout-minutes'?: number;
  steps?: Array<{ uses?: string; env?: Environment }>;
}

interface Workflow {
  env?: Environment;
  jobs: Record<string, Job>;
}

// behavioral-test-allow: the artifact under test IS the workflow file; how GitHub runs it has no runtime surface in this repository.
const load = (name: string): Workflow =>
  parse(readFileSync(join(process.cwd(), '.github', 'workflows', name), 'utf8')) as Workflow;

const overrides = (env: Environment | undefined): string[] =>
  Object.keys(env ?? {}).filter((key) => key === LIMIT_VARIABLE || key === TIME_VARIABLE);

describe.each(WORKFLOWS_WITH_A_REQUIRED_CHECK)('a stalled fetch in %s', (name) => {
  const workflow = load(name);
  const checkoutJobs = Object.values(workflow.jobs).filter((job) =>
    job.steps?.some((step) => step.uses?.startsWith(CHECKOUT_ACTION)),
  );

  it('is abandoned by git, so that the checkout action can try again', () => {
    expect(Number(workflow.env?.[LIMIT_VARIABLE])).toBe(ALMOST_NOTHING_BYTES_PER_SECOND);
    expect(Number(workflow.env?.[TIME_VARIABLE])).toBe(STALL_SECONDS);
  });

  it('keeps that limit in every job and step', () => {
    const nested = Object.values(workflow.jobs).flatMap((job) => [
      ...overrides(job.env),
      ...(job.steps ?? []).flatMap((step) => overrides(step.env)),
    ]);
    expect(nested).toEqual([]);
  });

  it('leaves room for every attempt inside the timeout of each job that checks out', () => {
    expect(checkoutJobs.length).toBeGreaterThan(0);
    for (const job of checkoutJobs) {
      expect((job['timeout-minutes'] ?? 0) * SECONDS_PER_MINUTE).toBeGreaterThan(
        STALLED_EVERY_TIME_SECONDS,
      );
    }
  });
});
