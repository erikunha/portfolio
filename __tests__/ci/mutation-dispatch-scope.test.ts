import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

interface WorkflowStep {
  id?: string;
  if?: string;
  run?: string;
  uses?: string;
  env?: Record<string, string>;
  with?: Record<string, string | number | boolean>;
  'continue-on-error'?: boolean;
}

interface WorkflowJob {
  name?: string;
  if?: string;
  needs?: string | string[];
  outputs?: Record<string, string>;
  'timeout-minutes'?: number;
  strategy?: { 'fail-fast'?: boolean; matrix: Record<string, unknown> };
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

function selectedJobs(event: string, scope = '', parts = '[{}]'): string[] {
  const context: Record<string, string> = {
    'github.event_name': event,
    'inputs.scope': scope,
    'needs.changed-plan.outputs.parts': parts,
  };
  const selected = new Set<string>();
  for (const [name, job] of Object.entries(jobs)) {
    const needsMet = [job.needs ?? []].flat().every((need) => selected.has(need));
    if (runsIf(job.if, context, needsMet)) selected.add(name);
  }

  return [...selected].sort();
}

const CHANGED_JOBS = ['changed-files', 'changed-part', 'changed-plan'];
const expression = (body: string) => `\${{ ${body} }}`;
const planJob = jobs['changed-plan'] as WorkflowJob;
const partJob = jobs['changed-part'] as WorkflowJob;
const verdictJob = jobs['changed-files'] as WorkflowJob;

function using(job: WorkflowJob, action: string): WorkflowStep {
  const found = job.steps.find((step) => step.uses?.startsWith(`actions/${action}@`));
  if (!found) throw new Error(`no ${action} step`);
  return found;
}

function running(job: WorkflowJob, script: string): WorkflowStep {
  const found = job.steps.find((step) => step.run?.includes(`scripts/gates/${script}`));
  if (!found) throw new Error(`no step runs ${script}`);
  return found;
}

describe('mutation job selection', () => {
  it('runs only the changed-files job on a manual changed dispatch', () => {
    expect(selectedJobs('workflow_dispatch', 'changed')).toEqual(CHANGED_JOBS);
  });

  it('runs the dry run and changed-files jobs on a pull request', () => {
    expect(selectedJobs('pull_request')).toEqual([...CHANGED_JOBS, 'dry-run']);
  });

  it('starts no mutation job when nothing is to mutate, and still gives the verdict', () => {
    for (const [event, scope] of [
      ['pull_request', ''],
      ['workflow_dispatch', 'changed'],
    ] as const) {
      const selected = selectedJobs(event, scope, '[]');
      expect(selected).not.toContain('changed-part');
      expect(selected).toContain('changed-files');
    }
  });

  it('runs the dry run and full mutation jobs on the weekly schedule', () => {
    expect(selectedJobs('schedule')).toEqual([
      'dry-run',
      'mutation',
      'mutation-score',
      'report-scheduled-failure',
    ]);
  });

  it('runs the dry run and full mutation jobs on a manual full dispatch', () => {
    expect(selectedJobs('workflow_dispatch', 'full')).toEqual([
      'dry-run',
      'mutation',
      'mutation-score',
    ]);
  });
});

describe('the changed files spread over parallel jobs', () => {
  it('mutates one part of the plan per job, and lets every job finish', () => {
    expect(partJob.needs).toBe('changed-plan');
    expect(partJob.strategy?.matrix).toEqual({
      part: expression('fromJSON(needs.changed-plan.outputs.parts)'),
    });
    expect(partJob.strategy?.['fail-fast']).toBe(false);
    expect(partJob.name).toContain(expression('matrix.part.label'));
    expect(running(partJob, 'mutation-changed-part.ts').env).toEqual({
      CHANGED_FILE: expression('matrix.part.file'),
      CHANGED_LINES: expression('matrix.part.lines'),
      CHANGED_PART: expression('strategy.job-index'),
    });
  });

  it('hands the plan outputs from the step that writes them', () => {
    expect(running(planJob, 'mutation-changed-plan.ts').id).toBe('plan');
    expect(planJob.outputs).toEqual({
      selection: expression('steps.plan.outputs.selection'),
      parts: expression('steps.plan.outputs.parts'),
    });
  });

  it('keeps the 30 minute limit of each mutation job', () => {
    expect(partJob['timeout-minutes']).toBe(30);
  });

  it('plans against the base of the pull request with the whole history', () => {
    expect(planJob.steps[0]?.with?.['fetch-depth']).toBe(0);
    const plan = running(planJob, 'mutation-changed-plan.ts');
    expect(plan.env?.BASE).toBe(expression("github.event.pull_request.base.sha || 'origin/main'"));
    expect(plan.run).toContain('--base "$BASE"');
  });

  it('keeps every expression out of the shell lines', () => {
    for (const job of [planJob, partJob, verdictJob]) {
      for (const step of job.steps) expect(step.run ?? '').not.toContain('${{');
    }
  });

  it('uploads what a part delivered under a name of its own', () => {
    const upload = using(partJob, 'upload-artifact');
    const output = 'steps.mutation.outputs.report-directory';

    expect(running(partJob, 'mutation-changed-part.ts').id).toBe('mutation');
    expect(upload.with?.name).toBe(
      `mutation-report-changed-part-${expression('strategy.job-index')}`,
    );
    expect(upload.with?.path).toBe(expression(output));
    expect(upload.with?.['if-no-files-found']).toBe('error');
    expect(runsIf(upload.if, {}, false)).toBe(false);
    expect(runsIf(upload.if, { [output]: '/tmp/part' }, false)).toBe(true);
  });
});

describe('the verdict of the changed files', () => {
  it('keeps the check name', () => {
    expect(verdictJob.name).toBe('Stryker mutation score of the changed files');
  });

  it('runs after every part whatever its result, so a failed part cannot skip it', () => {
    expect(verdictJob.needs).toEqual(['changed-plan', 'changed-part']);
    for (const context of [
      { 'github.event_name': 'pull_request' },
      { 'inputs.scope': 'changed' },
    ]) {
      expect(runsIf(verdictJob.if, context, false)).toBe(true);
    }
  });

  it('judges the job results and the selection it receives through env', () => {
    const verdict = running(verdictJob, 'mutation-changed-verdict.ts');

    expect(verdict.env).toEqual({
      PLAN_RESULT: expression('needs.changed-plan.result'),
      PART_RESULT: expression('needs.changed-part.result'),
      SELECTION: expression('needs.changed-plan.outputs.selection'),
    });
    expect(verdict.if).toBeUndefined();
    expect(verdict['continue-on-error']).toBeUndefined();
  });

  it('downloads every part into one directory, even after a failed part', () => {
    const download = using(verdictJob, 'download-artifact');
    const uploaded = String(using(partJob, 'upload-artifact').with?.name);

    expect(download.if).toBe('always()');
    expect(download['continue-on-error']).toBe(true);
    expect(download.with?.['merge-multiple']).toBe(true);
    expect(uploaded.startsWith(String(download.with?.pattern).replace('*', ''))).toBe(true);
    expect(running(verdictJob, 'mutation-changed-verdict.ts').run).toContain(
      `--parts ${download.with?.path}`,
    );
  });
});

it('uploads only canonical reports from a completed changed-files run', () => {
  const runner = running(verdictJob, 'mutation-changed-verdict.ts');
  const upload = using(verdictJob, 'upload-artifact');
  const output = 'steps.mutation.outputs.report-directory';
  const directory = { [output]: '/runner/temp/completed-mutation-report' };

  expect(runsIf(upload.if, {}, false)).toBe(false);
  expect(runsIf(upload.if, {})).toBe(false);
  expect(runsIf(upload.if, directory, false)).toBe(true);
  expect(runsIf(upload.if, directory)).toBe(true);
  expect(runner.id).toBe('mutation');
  expect(upload.with?.name).toBe('mutation-report-changed-files');
  expect(upload.with?.path).toBe(expression(output));
});
