import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

interface Step {
  name?: string;
  run?: string;
  env?: Record<string, string>;
}

const text = readFileSync(join(process.cwd(), '.github/workflows/github-city-refresh.yml'), 'utf8');
const workflow = parse(text) as {
  on: { schedule: { cron: string }[]; workflow_dispatch: { inputs: object } };
  env?: Record<string, string>;
  permissions: Record<string, string>;
  jobs: {
    refresh: {
      if: string;
      env?: Record<string, string>;
      permissions?: Record<string, string>;
      steps: Step[];
    };
  };
};

const job = workflow.jobs.refresh;
const publish = job.steps.filter((step) => step.run?.includes('publish:github-city'));

const expression = (body: string) => ['$', `{{ ${body} }}`].join('');

describe('the city refresh', () => {
  it('runs once a day, and by hand', () => {
    expect(workflow.on.schedule).toEqual([{ cron: '10 3 * * *' }]);
    expect(Object.keys(workflow.on.workflow_dispatch.inputs)).toEqual(['accept_missing']);
    expect(job.if).toBe("github.ref == 'refs/heads/main'");
  });

  it('can write nothing to the repository', () => {
    const scopes = { ...workflow.permissions, ...job.permissions };
    expect(Object.values(scopes).every((scope) => scope === 'read')).toBe(true);
  });

  it('publishes with the built-in token and the two publish secrets, in one step only', () => {
    expect(publish).toHaveLength(1);
    expect(publish[0]?.env).toEqual({
      GH_TOKEN: expression('github.token'),
      UPSTASH_REDIS_REST_URL: expression('secrets.EVAL_PUBLISH_REDIS_REST_URL'),
      UPSTASH_REDIS_REST_TOKEN: expression('secrets.EVAL_PUBLISH_REDIS_REST_TOKEN'),
      EVAL_PUBLISH: '1',
      ACCEPT: expression("inputs.accept_missing && '--accept-missing' || ''"),
    });
    expect(text.match(/secrets\./g)).toHaveLength(2);
    expect(Object.keys({ ...workflow.env, ...job.env })).toEqual([]);
  });
});
