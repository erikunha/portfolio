import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

// behavioral-test-allow: the artifact under test IS smoke.yml; a job's trigger, dependency and failure policy have no runtime surface in this repository.
const TEXT = readFileSync(join(process.cwd(), '.github', 'workflows', 'smoke.yml'), 'utf8');

type Step = {
  uses?: string;
  run?: string;
  env?: Record<string, string>;
  with?: Record<string, unknown>;
};
type Job = {
  if?: string;
  needs?: string | string[];
  'continue-on-error'?: boolean;
  'timeout-minutes'?: number;
  permissions?: Record<string, string>;
  steps: Step[];
};
const workflow = parse(TEXT) as { on: unknown; permissions: unknown; jobs: Record<string, Job> };
const indexnow = workflow.jobs.indexnow as Job;
const jobText = (): string => JSON.stringify(indexnow);

describe('smoke.yml IndexNow job', () => {
  it('exists beside the smoke job and keeps the deployment_status trigger', () => {
    expect(Object.keys(workflow.jobs)).toEqual(['smoke', 'indexnow', 'report']);
    expect(workflow.on).toEqual({ deployment_status: null });
  });

  it('runs only after a successful smoke job, for a successful Production deployment', () => {
    expect(indexnow.needs).toBe('smoke');
    expect(indexnow.if).toContain("github.event.deployment_status.state == 'success'");
    expect(indexnow.if).toContain("github.event.deployment.environment == 'Production'");
  });

  it('can never fail the run: the job tolerates failure and the smoke job does not wait on it', () => {
    expect(indexnow['continue-on-error']).toBe(true);
    expect(workflow.jobs.smoke?.needs).toBeUndefined();
  });

  it('runs the IndexNow script with bare node', () => {
    const runs = indexnow.steps.map((step) => step.run ?? '');
    expect(runs.some((run) => run.includes('node scripts/ci/indexnow-ping.ts'))).toBe(true);
  });

  it('uses no secret: the key is public by design', () => {
    expect(jobText()).not.toMatch(/secrets\./);
  });

  it('holds a read-only token and a timeout', () => {
    expect(indexnow.permissions).toEqual({ contents: 'read' });
    expect(indexnow['timeout-minutes']).toBeGreaterThan(0);
  });

  it('checks out without persisting credentials', () => {
    const checkout = indexnow.steps.find((step) => step.uses?.startsWith('actions/checkout@'));
    expect(checkout?.with?.['persist-credentials']).toBe(false);
  });

  it('leaves the smoke job without any IndexNow call', () => {
    expect(JSON.stringify(workflow.jobs.smoke)).not.toMatch(/indexnow/i);
  });
});
