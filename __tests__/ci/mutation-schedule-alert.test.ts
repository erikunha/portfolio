import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const SUBPROCESS_TEST_TIMEOUT_MS = 30_000;

type Step = { uses?: string; run?: string; env?: Record<string, string> };
type Job = {
  needs?: string | string[];
  if?: string;
  permissions?: Record<string, string>;
  steps: Step[];
};

// behavioral-test-allow: the shell script lives in mutation.yml and is executed below against a stand-in for gh
const workflow = parse(
  readFileSync(join(process.cwd(), '.github/workflows/mutation.yml'), 'utf8'),
) as { permissions?: Record<string, string>; jobs: Record<string, Job> };

const JOB_NAME = 'report-scheduled-failure';
const report = workflow.jobs[JOB_NAME];
const step = report?.steps[0];
const script = step?.run ?? '';

const TITLE = 'Scheduled mutation run has no score';
const RUN_URL = 'https://github.com/o/r/actions/runs/1';
const OPEN = { number: 7, title: TITLE };
const NEAR_TITLE = { number: 8, title: `${TITLE} on a branch` };
const EXPRESSION_OPEN = ['$', '{{'].join('');
const expression = (body: string) => `${EXPRESSION_OPEN} ${body} }}`;

type Results = { DRY_RUN: string; MUTATION: string; SCORE: string };
const PASSED: Results = { DRY_RUN: 'success', MUTATION: 'success', SCORE: 'success' };

const summary = ({ DRY_RUN, MUTATION, SCORE }: Results) =>
  `dry-run=${DRY_RUN}, mutation=${MUTATION}, score=${SCORE}. Run: ${RUN_URL}`;

function reportWith(results: Results, openIssues: object[]) {
  const dir = mkdtempSync(join(tmpdir(), 'mutation-alert-'));
  const calls = join(dir, 'calls');
  writeFileSync(join(dir, 'issues.json'), JSON.stringify(openIssues));
  writeFileSync(
    join(dir, 'gh'),
    [
      '#!/usr/bin/env bash',
      'if [ "$2" = "list" ]; then',
      `  while [ "$1" != "--jq" ]; do shift; done`,
      `  jq -r "$2" "${join(dir, 'issues.json')}"`,
      'else',
      `  printf '%s\\n' "$*" >> "${calls}"`,
      'fi',
      '',
    ].join('\n'),
  );
  chmodSync(join(dir, 'gh'), 0o755);
  const { status } = spawnSync('bash', ['-e', '-c', script], {
    env: {
      ...process.env,
      ...results,
      RUN_URL,
      ISSUE_TITLE: TITLE,
      PATH: `${dir}:${process.env.PATH}`,
    },
  });
  const made = existsSync(calls) ? readFileSync(calls, 'utf8').trim().split('\n') : [];
  rmSync(dir, { recursive: true });
  return { status, calls: made };
}

describe('the alert for a scheduled mutation run without a score', () => {
  it('runs only for the schedule event, after all three jobs, even when they fail', () => {
    expect(report?.needs).toEqual(['dry-run', 'mutation', 'mutation-score']);
    expect(report?.if).toBe("always() && github.event_name == 'schedule'");
  });

  it('grants issues: write to that job alone and keeps contents: read on top', () => {
    expect(workflow.permissions).toEqual({ contents: 'read' });
    expect(report?.permissions).toEqual({ issues: 'write' });
    const writers = Object.entries(workflow.jobs)
      .filter(([, job]) => Object.values(job.permissions ?? {}).includes('write'))
      .map(([name]) => name);
    expect(writers).toEqual([JOB_NAME]);
  });

  it('checks out nothing and uses no action, so it runs no code from the repository', () => {
    expect(report?.steps).toHaveLength(1);
    expect(step?.uses).toBeUndefined();
  });

  it('passes job results through env, never expanding an expression inside the script', () => {
    expect(step?.env).toMatchObject({
      DRY_RUN: expression('needs.dry-run.result'),
      MUTATION: expression('needs.mutation.result'),
      SCORE: expression('needs.mutation-score.result'),
      ISSUE_TITLE: TITLE,
    });
    expect(script).not.toContain(EXPRESSION_OPEN);
  });

  it('opens one issue, comments on it, and closes it', () => {
    expect(script.indexOf('gh issue list')).toBeGreaterThan(-1);
    expect(script.indexOf('gh issue list')).toBeLessThan(script.indexOf('gh issue create'));
    expect(script).toContain('gh issue close');
  });
});

describe('the issue a scheduled mutation run leaves', {
  timeout: SUBPROCESS_TEST_TIMEOUT_MS,
}, () => {
  it('is left alone when every job passed and none is open', () => {
    expect(reportWith(PASSED, [NEAR_TITLE])).toEqual({ status: 0, calls: [] });
  });

  it('is closed by the next run with a score', () => {
    expect(reportWith(PASSED, [OPEN])).toEqual({
      status: 0,
      calls: [`issue close 7 --comment The scheduled run has a score again. ${summary(PASSED)}`],
    });
  });

  it.each([
    { ...PASSED, DRY_RUN: 'failure' },
    { ...PASSED, MUTATION: 'cancelled' },
    { ...PASSED, SCORE: 'skipped' },
  ])('is opened once for dry-run=$DRY_RUN mutation=$MUTATION score=$SCORE', (results) => {
    expect(reportWith(results, [NEAR_TITLE])).toEqual({
      status: 0,
      calls: [`issue create --title ${TITLE} --body ${summary(results)}`],
    });
  });

  it('gets a comment from the next run without a score, and no second issue', () => {
    const results = { ...PASSED, MUTATION: 'failure' };
    expect(reportWith(results, [OPEN])).toEqual({
      status: 0,
      calls: [`issue comment 7 --body Still failing: ${summary(results)}`],
    });
  });
});
