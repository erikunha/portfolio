import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { parse } from 'yaml';

interface WorkflowStep {
  id?: string;
  if?: string;
  run?: string;
  uses?: string;
  env?: Record<string, string>;
  with?: Record<string, string>;
  'continue-on-error'?: boolean;
}

interface WorkflowJob {
  if?: string;
  needs?: string | string[];
  'timeout-minutes'?: number;
  env?: Record<string, string>;
  strategy?: { 'fail-fast'?: boolean; matrix: { shard: number[] } };
  steps: WorkflowStep[];
}

const { jobs } = parse(readFileSync('.github/workflows/mutation.yml', 'utf8')) as {
  jobs: Record<string, WorkflowJob>;
};
const shardJob = jobs.mutation as WorkflowJob;
const scoreJob = jobs['mutation-score'] as WorkflowJob;
const GITHUB_JOB_LIMIT_MINUTES = 360;
const SHARD_CONFIG_URL = new URL('../../scripts/gates/stryker-shard.config.mjs', import.meta.url)
  .href;

function step(job: WorkflowJob, predicate: (step: WorkflowStep) => boolean): WorkflowStep {
  const found = job.steps.find(predicate);
  if (!found) throw new Error('step not found');
  return found;
}

describe('weekly mutation shards', () => {
  let shardConfig: { incremental?: boolean };

  beforeAll(async () => {
    vi.stubEnv('STRYKER_SHARD_FILES', '["lib/a.ts"]');
    ({ default: shardConfig } = await import(SHARD_CONFIG_URL));
  });

  it('runs every shard index from 0 to the declared count minus one', () => {
    const count = Number(shardJob.env?.SHARD_COUNT);
    expect(shardJob.strategy?.matrix.shard).toEqual(Array.from({ length: count }, (_, i) => i));
  });

  it('lets the other shards finish when one fails', () => {
    expect(shardJob.strategy?.['fail-fast']).toBe(false);
  });

  it('keeps each shard inside the GitHub job limit and above the old 120 minute cap', () => {
    const limit = shardJob['timeout-minutes'] ?? 0;
    expect(limit).toBeLessThanOrEqual(GITHUB_JOB_LIMIT_MINUTES);
    expect(limit).toBeGreaterThanOrEqual(120);
  });

  it('mutates only the files of its own shard through the shard configuration', () => {
    const select = step(shardJob, (candidate) => candidate.id === 'files');
    expect(select.run).toContain('scripts/gates/mutation-shard.ts');
    const run = step(shardJob, (candidate) => candidate.run?.includes('stryker run') === true);
    expect(run.run).toContain('scripts/gates/stryker-shard.config.mjs');
    expect(run.env?.STRYKER_SHARD_FILES).toContain('steps.files.outputs');
  });

  it('measures every mutant: Stryker reads no earlier result and the job restores none', () => {
    expect(
      shardConfig.incremental,
      'Stryker also reports the files an earlier run held, so a file that moved to another shard is in two reports',
    ).toBe(false);
    expect(shardJob.steps.filter(({ uses }) => uses?.startsWith('actions/cache'))).toEqual([]);
  });

  it('uploads its report even when the run failed, and fails when there is none', () => {
    const upload = step(
      shardJob,
      (candidate) => candidate.uses?.startsWith('actions/upload-artifact@') === true,
    );
    expect(upload.if).toBe('always()');
    expect(upload.with?.name).toContain('mutation-report-shard-');
    expect(upload.with?.['if-no-files-found']).toBe('error');
  });
});

describe('weekly mutation score guard', () => {
  it('runs after every shard job whatever its result, on weekly and full runs only', () => {
    expect(scoreJob.needs).toBe('mutation');
    expect(scoreJob.if).toContain('always()');
    expect(scoreJob.if).toContain("github.event_name != 'pull_request'");
    expect(scoreJob.if).toContain("inputs.scope != 'changed'");
  });

  it('passes the shard result and the shard count to the guard', () => {
    const guard = step(
      scoreJob,
      (candidate) => candidate.run?.includes('check-mutation-weekly.ts') === true,
    );
    expect(Object.values(guard.env ?? {}).join(' ')).toContain('needs.mutation.result');
    expect(guard.run).toContain('--expect');
    expect(guard.run).toContain('SHARD_COUNT');
  });

  it('downloads the reports even after a failed shard so the guard names the cause', () => {
    const download = step(
      scoreJob,
      (candidate) => candidate.uses?.startsWith('actions/download-artifact@') === true,
    );
    expect(download.if).toBe('always()');
    expect(download['continue-on-error']).toBe(true);
    expect(download.with?.pattern).toBe('mutation-report-shard-*');
  });
});
