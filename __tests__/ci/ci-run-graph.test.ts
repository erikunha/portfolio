import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

interface Workflow {
  concurrency: { group: string; 'cancel-in-progress': boolean | string };
  jobs: Record<string, { needs?: string | string[] }>;
}

const ci = parse(
  readFileSync(path.join(process.cwd(), '.github/workflows/ci.yml'), 'utf8'),
) as Workflow;

const expression = (body: string) => `\${{ ${body} }}`;

const needsOf = (job: string) => [ci.jobs[job]?.needs ?? []].flat();

describe('the CI run graph', () => {
  it('cancels a superseded pull request run and no other run', () => {
    expect(ci.concurrency).toEqual({
      group: `${expression('github.workflow')}-${expression('github.ref')}`,
      'cancel-in-progress': expression("github.event_name == 'pull_request'"),
    });
  });

  it('starts the build after lint and types, beside the unit shards', () => {
    expect(needsOf('build').sort()).toEqual(['quality-fast', 'typecheck']);
  });

  it('attests a build on main only after the unit coverage merge passed', () => {
    expect(needsOf('attest-build').sort()).toEqual(['build', 'unit-coverage']);
  });

  it('still requires the unit shards and their coverage before a merge', () => {
    expect(needsOf('ci-gate')).toEqual(
      expect.arrayContaining(['unit', 'unit-coverage', 'test', 'build', 'e2e-functional']),
    );
  });
});
