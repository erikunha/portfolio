import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

interface Step {
  name?: string;
  uses?: string;
  if?: string;
  run?: string;
  with?: Record<string, unknown>;
  env?: Record<string, string>;
}

const workflow = parse(readFileSync(join(process.cwd(), '.github/workflows/ci.yml'), 'utf8')) as {
  jobs: Record<string, { steps?: Step[] }>;
};

const steps = workflow.jobs.unit?.steps ?? [];
const trust = steps.find((step) => step.run?.includes('pnpm check:lockfile-trust'));

describe('the lockfile publish-trust step', () => {
  it('runs in a job that has the history of the base commit', () => {
    const checkout = steps.find((step) => step.uses?.startsWith('actions/checkout@'));
    expect(checkout?.with?.['fetch-depth']).toBe(0);
    expect(trust?.run).toBe('pnpm check:lockfile-trust --base "$BASE"');
  });

  it('compares with the base of a pull request or the previous commit of a push', () => {
    expect(trust?.env?.BASE).toBe(
      `\${{ github.event.pull_request.base.sha || github.event.before || 'origin/main' }}`,
    );
  });

  it('runs once, and on a pull request only when the lockfile changed', () => {
    expect(trust?.if).toBe(
      "matrix.shard == 1 && (github.event_name != 'pull_request' || steps.lockfile-diff.outputs.changed == 'true')",
    );
  });
});
