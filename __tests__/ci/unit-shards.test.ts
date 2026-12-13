import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parse } from 'yaml';

const SHARD_ENV = 'UNIT_SHARD';
const BLOB_ARTIFACT_PREFIX = 'unit-blob-';
const MERGE_SCRIPT = 'test:merge';
const expression = (inner: string): string => `\${{ ${inner} }}`;

interface Step {
  name?: string;
  run?: string;
  uses?: string;
  env?: Record<string, string>;
  with?: Record<string, unknown>;
}

interface Job {
  needs?: string | string[];
  strategy?: { matrix?: { shard?: number[] }; 'fail-fast'?: boolean };
  concurrency?: { group?: string };
  steps?: Step[];
}

const ROOT = process.cwd();
const workflow = parse(readFileSync(`${ROOT}/.github/workflows/ci.yml`, 'utf8')) as {
  jobs: Record<string, Job>;
};
const packageScripts = (
  JSON.parse(readFileSync(`${ROOT}/package.json`, 'utf8')) as { scripts: Record<string, string> }
).scripts;
const test = workflow.jobs.test as Job;
const merge = workflow.jobs['unit-coverage'] as Job;
const stepsOf = (job: Job): Step[] => job.steps ?? [];

describe('the unit suite runs as shards that a merge job joins', () => {
  it('splits the suite across at least two runners and lets a failing leg report beside the others', () => {
    expect(test.strategy?.matrix?.shard?.length ?? 0).toBeGreaterThanOrEqual(2);
    expect(test.strategy?.['fail-fast']).toBe(false);
  });

  it('keeps one concurrency group per leg, so a leg never cancels its sibling', () => {
    expect(test.concurrency?.group).toContain('matrix.shard');
  });

  it('names the leg as an index over the leg count and keeps the step command the local one', () => {
    const unit = stepsOf(test).find((step) => step.name === 'Unit tests');
    expect(unit?.env?.[SHARD_ENV]).toBe(
      `${expression('matrix.shard')}/${expression('strategy.job-total')}`,
    );
    expect(unit?.run).toBe('pnpm test:coverage');
  });

  it('uploads the blob of each leg under a name the merge job downloads by pattern', () => {
    const upload = stepsOf(test).find((step) => step.uses?.startsWith('actions/upload-artifact'));
    expect(upload?.with?.name).toBe(`${BLOB_ARTIFACT_PREFIX}${expression('matrix.shard')}`);
    const download = stepsOf(merge).find((step) =>
      step.uses?.startsWith('actions/download-artifact'),
    );
    expect(download?.with?.pattern).toBe(`${BLOB_ARTIFACT_PREFIX}*`);
    expect(download?.with?.['merge-multiple']).toBe(true);
    expect(download?.with?.path).toBe(upload?.with?.path);
  });

  it('joins the legs in a job that runs the merge script and publishes the coverage report', () => {
    expect([merge.needs].flat()).toEqual(['test']);
    expect(packageScripts[MERGE_SCRIPT]).toContain('--merge-reports');
    expect(packageScripts[MERGE_SCRIPT]).toContain('--coverage');
    const commands = stepsOf(merge).map((step) => step.run);
    expect(commands).toContain(`pnpm ${MERGE_SCRIPT}`);
    const report = stepsOf(merge).find((step) => step.uses?.startsWith('actions/upload-artifact'));
    expect(report?.with?.name).toBe('coverage-report');
  });

  it('runs the once-per-run checks on the first leg only', () => {
    const once = ['Dependency vulnerability audit', 'Mutation runner canary'];
    for (const prefix of once) {
      const step = stepsOf(test).find((candidate) => candidate.name?.startsWith(prefix));
      expect((step as { if?: string }).if).toContain('matrix.shard == 1');
    }
  });
});

describe('the Vitest config for one leg of a sharded run', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  async function loadConfig(shard: string) {
    vi.stubEnv(SHARD_ENV, shard);
    vi.resetModules();
    const { default: config } = await import('../../vitest.config');
    return config.test;
  }

  it('selects its shard, records a blob and leaves the coverage thresholds to the merge', async () => {
    const leg = await loadConfig('2/3');
    expect(Reflect.get(leg ?? {}, 'shard')).toBe('2/3');
    expect(leg?.reporters).toContain('blob');
    expect(leg?.coverage?.thresholds).toEqual({});
  });

  it('runs the whole suite with the thresholds when no shard is named', async () => {
    const whole = await loadConfig('');
    expect(Reflect.get(whole ?? {}, 'shard')).toBeUndefined();
    expect(whole?.reporters).not.toContain('blob');
    expect(whole?.coverage?.thresholds).toMatchObject({ lines: 80, branches: 70 });
  });
});
