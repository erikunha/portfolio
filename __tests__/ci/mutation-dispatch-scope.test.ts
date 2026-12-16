import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

interface WorkflowStep {
  id?: string;
  if?: string;
  run?: string;
  uses?: string;
  with?: { name?: string; path?: string };
}

interface WorkflowJob {
  if?: string;
  steps: WorkflowStep[];
}

const { jobs } = parse(readFileSync('.github/workflows/mutation.yml', 'utf8')) as {
  jobs: Record<string, WorkflowJob>;
};

function runsIf(
  condition: string | undefined,
  context: Record<string, string>,
  succeeded = true,
): boolean {
  if (condition === undefined) return succeeded;
  if (!succeeded && !condition.includes('always()')) return false;

  return condition.split(' || ').some((branch) =>
    branch.split(' && ').every((term) => {
      if (term === 'always()') return true;

      const [, key, operator, expected] = /^([\w.-]+) (==|!=) '([^']*)'$/.exec(term) ?? [];
      if (key === undefined) throw new Error(`Unsupported mutation workflow condition: ${term}`);

      const equal = (context[key] ?? '') === expected;
      return operator === '==' ? equal : !equal;
    }),
  );
}

function selectedJobs(event: string, scope = ''): string[] {
  const context: Record<string, string> = { 'github.event_name': event, 'inputs.scope': scope };

  return Object.entries(jobs)
    .filter(([, job]) => runsIf(job.if, context))
    .map(([name]) => name)
    .sort();
}

describe('mutation job selection', () => {
  it('runs only the changed-files job on a manual changed dispatch', () => {
    expect(selectedJobs('workflow_dispatch', 'changed')).toEqual(['changed-files']);
  });

  it('runs the dry run and changed-files jobs on a pull request', () => {
    expect(selectedJobs('pull_request')).toEqual(['changed-files', 'dry-run']);
  });

  it('runs the dry run and full mutation jobs on the weekly schedule', () => {
    expect(selectedJobs('schedule')).toEqual(['dry-run', 'mutation', 'mutation-score']);
  });

  it('runs the dry run and full mutation jobs on a manual full dispatch', () => {
    expect(selectedJobs('workflow_dispatch', 'full')).toEqual([
      'dry-run',
      'mutation',
      'mutation-score',
    ]);
  });
});

it('uploads only canonical reports from a completed changed-files run', () => {
  const steps = jobs['changed-files']?.steps ?? [];
  const runner = steps.find((step) => step.run?.startsWith('pnpm check:mutation-changed '));
  const upload = steps.find((step) => step.uses?.startsWith('actions/upload-artifact@'));
  const output = 'steps.mutation.outputs.report-directory';
  const directory = { [output]: '/runner/temp/completed-mutation-report' };
  const reportDirectory = `\${{ ${output} }}`;

  expect(runsIf(upload?.if, {}, false)).toBe(false);
  expect(runsIf(upload?.if, {})).toBe(false);
  expect(runsIf(upload?.if, directory, false)).toBe(true);
  expect(runsIf(upload?.if, directory)).toBe(true);
  expect(runner?.id).toBe('mutation');
  expect(upload?.with?.name).toBe('mutation-report-changed-files');
  expect(upload?.with?.path?.trim().split('\n').sort()).toEqual([
    `${reportDirectory}/mutation-report.html`,
    `${reportDirectory}/mutation-report.json`,
  ]);
});
