import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

interface Concurrency {
  group: string;
  'cancel-in-progress': boolean | string;
}

interface Job {
  needs?: string | string[];
  concurrency?: Concurrency;
  strategy?: { matrix?: { shard?: unknown[] } };
}

interface Workflow {
  concurrency: Concurrency;
  jobs: Record<string, Job>;
}

interface Run {
  event: 'pull_request' | 'push' | 'workflow_dispatch';
  ref: string;
  sha: string;
}

const ci = parse(
  readFileSync(path.join(process.cwd(), '.github/workflows/ci.yml'), 'utf8'),
) as Workflow;

const EXPRESSION = /\$\{\{(.*?)\}\}/g;
const QUOTED = /^'(.*)'$/;
const WORKFLOW_SLOT = 'workflow';

const needsOf = (job: string) => [ci.jobs[job]?.needs ?? []].flat();

function lookup(term: string, context: Record<string, string>): string {
  const literal = QUOTED.exec(term.trim())?.[1];
  if (literal !== undefined) return literal;
  const value = context[term.trim()];
  if (value === undefined) throw new Error(`unmodelled term in a concurrency value: ${term}`);
  return value;
}

function compare(term: string, context: Record<string, string>): string | boolean {
  const [left = '', right, ...rest] = term.split('==');
  if (rest.length > 0) throw new Error(`unmodelled comparison: ${term}`);
  return right === undefined
    ? lookup(left, context)
    : lookup(left, context) === lookup(right, context);
}

function evaluate(body: string, context: Record<string, string>): string | boolean {
  let either: string | boolean = false;
  for (const alternative of body.split('||')) {
    let all: string | boolean = true;
    for (const term of alternative.split('&&')) all = all && compare(term, context);
    either = either || all;
  }
  return either;
}

function fill(template: string, run: Run, shard: unknown): string {
  const context = {
    'github.workflow': 'CI',
    'github.event_name': run.event,
    'github.ref': run.ref,
    'github.sha': run.sha,
    'matrix.shard': String(shard),
  };
  return template.replace(EXPRESSION, (_, body: string) => String(evaluate(body, context)));
}

function concurrencyOf(run: Run): { slot: string; group: string; cancels: boolean }[] {
  const legs = Object.entries(ci.jobs).flatMap(([job, { concurrency, strategy }]) =>
    concurrency === undefined
      ? []
      : (strategy?.matrix?.shard ?? [undefined]).map((shard) => ({
          slot: `${job} ${String(shard)}`,
          block: concurrency,
          shard,
        })),
  );
  const top = { slot: WORKFLOW_SLOT, block: ci.concurrency, shard: undefined as unknown };
  return [top, ...legs].map(({ slot, block, shard }) => ({
    slot,
    group: fill(block.group, run, shard),
    cancels: fill(String(block['cancel-in-progress']), run, shard) === 'true',
  }));
}

function sharedSlots(first: Run, second: Run): string[] {
  const later = new Map(concurrencyOf(second).map(({ slot, group }) => [slot, group]));
  return concurrencyOf(first)
    .filter(({ slot, group }) => later.get(slot) === group)
    .map(({ slot }) => slot);
}

const ON_MAIN: Run = { event: 'push', ref: 'refs/heads/main', sha: 'a1' };
const NEXT_ON_MAIN: Run = { ...ON_MAIN, sha: 'b2' };
const ON_PR: Run = { event: 'pull_request', ref: 'refs/pull/7/merge', sha: 'c3' };
const NEXT_ON_PR: Run = { ...ON_PR, sha: 'd4' };
const DISPATCH_ON_MAIN: Run = { ...ON_MAIN, event: 'workflow_dispatch' };

describe('the CI run graph', () => {
  it('gives two commits pushed to main no concurrency group in common, at either level', () => {
    expect(sharedSlots(ON_MAIN, NEXT_ON_MAIN)).toEqual([]);
  });

  it('keeps a manual run on main out of the groups of a push', () => {
    expect(sharedSlots(ON_MAIN, DISPATCH_ON_MAIN)).toEqual([]);
  });

  it('cancels a superseded pull request run at both levels', () => {
    const later = concurrencyOf(NEXT_ON_PR);
    expect(sharedSlots(ON_PR, NEXT_ON_PR)).toEqual(later.map(({ slot }) => slot));
    expect(later.filter(({ cancels }) => !cancels)).toEqual([]);
  });

  it('does not cancel a run of main at the workflow level', () => {
    expect(concurrencyOf(ON_MAIN)[0]).toMatchObject({ slot: WORKFLOW_SLOT, cancels: false });
  });

  it.each([ON_MAIN, ON_PR])(
    'gives every job leg of one $event run its own group, so none cancels another',
    (run) => {
      const groups = concurrencyOf(run).map(({ group }) => group);
      expect(groups.length).toBeGreaterThan(1);
      expect(new Set(groups).size).toBe(groups.length);
    },
  );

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
