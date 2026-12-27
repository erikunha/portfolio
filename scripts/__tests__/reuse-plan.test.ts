import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { parse } from 'yaml';
import { planReuse } from '../ci/reuse-plan';
import { LEGS } from '../lib/reuse-inputs';
import {
  BRANCH,
  type Files,
  history,
  removeTemporary,
  repository as sharedRepository,
} from './reuse-repository';

const TIMEOUT_MS = 60_000;
const NOW = Date.parse('2026-12-26T18:00:00Z');
const HOUR_MS = 3_600_000;
const REPOSITORY = 'owner/portfolio';
const PR = 7;
const ALL = LEGS.map((leg) => leg.key).sort();

const BASE_FILES: Record<string, string> = {
  'app/page.ts': 'export const page = 1;\n',
  '.github/workflows/ci.yml': 'name: CI\n',
  'docs/note.md': 'note\n',
  '__tests__/unit.test.ts': 'export {};\n',
  'components/a/a.e2e.ts': "import '../../tests/e2e/_helpers/shared';\n",
  'tests/e2e/_helpers/shared.ts': 'export const shared = 1;\n',
  'tests/e2e/_helpers/page-only.ts': 'export const pageOnly = 1;\n',
  'tests/e2e/_helpers/stall-recovery-reporter.ts': 'export default 1;\n',
  'tests/e2e/_helpers/inp-only.ts': 'export const inpOnly = 1;\n',
  'tests/e2e/fixtures/feed.ts': 'export const feed = 1;\n',
  'tests/e2e/page.spec.ts': "import './_helpers/page-only';\n",
  'tests/inp/inp.spec.ts': "import '../e2e/_helpers/inp-only';\n",
  'tests/a11y/axe.spec.ts': 'export {};\n',
};

afterAll(removeTemporary);

const repository = (base: Files = {}) => sharedRepository(base, BASE_FILES);

interface Run {
  head: string;
  base: string;
  conclusion?: string;
  hoursAgo?: number;
  repository?: string;
  pull?: number;
  name?: (job: string) => string;
}

interface World {
  runs: Run[];
  pulls?: { number: number; base: { ref: string } }[];
  events?: { event: string }[];
}

function api({ runs, pulls, events }: World) {
  return async (path: string): Promise<unknown> => {
    const jobsOf = /actions\/runs\/(\d+)\/jobs/.exec(path);
    if (jobsOf) {
      const run = runs[Number(jobsOf[1]) - 1];
      if (!run) throw new Error('no such run');
      const completed = new Date(NOW - (run.hoursAgo ?? 1) * HOUR_MS).toISOString();
      const names = [...new Set(LEGS.map((leg) => leg.job))];
      return {
        total_count: names.length,
        jobs: names.map((job) => ({
          name: run.name?.(job) ?? `${job} [base ${run.base}]`,
          completed_at: completed,
          steps: LEGS.filter((leg) => leg.job === job).map((leg) => ({
            name: leg.step,
            conclusion: run.conclusion ?? 'success',
          })),
        })),
      };
    }
    if (path.includes('/actions/workflows/ci.yml/runs')) {
      return {
        workflow_runs: runs.map((run, index) => ({
          id: index + 1,
          head_sha: run.head,
          head_repository: { full_name: run.repository ?? REPOSITORY },
          pull_requests: [{ number: run.pull ?? PR }],
        })),
      };
    }
    if (path.includes('/pulls?')) return pulls ?? [{ number: PR, base: { ref: 'main' } }];
    if (path.includes('/issues/')) return events ?? [];
    throw new Error(`unexpected ${path}`);
  };
}

const environment = (head: string, extra: Record<string, string> = {}) => ({
  GITHUB_EVENT_NAME: 'pull_request',
  GITHUB_REPOSITORY: REPOSITORY,
  GITHUB_RUN_ID: '999',
  GITHUB_RUN_ATTEMPT: '1',
  HEAD_REPOSITORY: REPOSITORY,
  HEAD_REF: BRANCH,
  HEAD_SHA: head,
  BASE_REF: 'main',
  DEFAULT_BRANCH: 'main',
  PR_NUMBER: String(PR),
  ...extra,
});

interface Scenario {
  first?: Files;
  second?: Files;
  base?: Files;
  run?: Partial<Run>;
  env?: Record<string, string>;
  world?: Partial<World>;
}

async function plan({ first, second, base, run, env, world }: Scenario = {}) {
  const repo = history(
    base,
    [
      first ?? { 'app/page.ts': 'export const page = 2;\n' },
      second ?? { 'docs/note.md': 'changed\n' },
    ],
    BASE_FILES,
  );
  const [old = '', head = ''] = repo.commits;
  const result = await planReuse({
    root: repo.root,
    env: environment(head, env),
    now: NOW,
    get: api({ runs: [{ head: old, base: repo.main, ...run }], ...world }),
  });
  return { ...result, keys: Object.keys(result.reused).sort(), old, main: repo.main };
}

const without = (...keys: string[]) => ALL.filter((key) => !keys.includes(key));
const COMPONENTS = ALL.filter((key) => key.endsWith('-components'));

describe('planReuse', { timeout: TIMEOUT_MS }, () => {
  it('reuses every step when the trees differ only in files no step reads', async () => {
    const result = await plan({
      second: {
        'docs/note.md': 'changed\n',
        '__tests__/unit.test.ts': 'export const a = 1;\n',
        'tests/e2e/page.spec.ts': "import './_helpers/page-only';\nexport {};\n",
      },
    });
    expect(result.keys).toEqual(ALL);
    expect(result.reused.axe).toBe(result.old.slice(0, 8));
    expect(result.labels['mobile-1/2']).toBe(
      ` [base ${result.main}] reused from ${result.old.slice(0, 8)}`,
    );
    expect(result.skip).toMatchObject({ 'desktop-1/2': true, 'mobile-2/2': true });
    expect(result.summary).toContain(`axe reused from ${result.old.slice(0, 8)}`);
  });

  it('reuses on an equal tree', async () => {
    expect((await plan({ second: {} })).keys).toEqual(ALL);
  });

  it('runs every step when one app file changed', async () => {
    const result = await plan({ second: { 'app/page.ts': 'export const page = 3;\n' } });
    expect(result.keys).toEqual([]);
    expect(result.skip).toEqual({});
    expect(result.labels['mobile-1/2']).toBe(` [base ${result.main}]`);
  });

  it.each([
    ['a helper a component spec imports', 'tests/e2e/_helpers/shared.ts', without(...COMPONENTS)],
    ['a helper the INP spec imports', 'tests/e2e/_helpers/inp-only.ts', without('inp')],
    ['a helper only page specs import', 'tests/e2e/_helpers/page-only.ts', ALL],
    ['the stall reporter', 'tests/e2e/_helpers/stall-recovery-reporter.ts', []],
    ['a fixture', 'tests/e2e/fixtures/feed.ts', []],
    ['a helper no spec imports', 'tests/e2e/_helpers/orphan.ts', []],
  ])('runs what reads %s', async (_label, file, expected) => {
    expect((await plan({ second: { [file]: 'export const changed = 2;\n' } })).keys).toEqual(
      expected,
    );
  });

  it('runs every step when a helper was deleted', async () => {
    const result = await plan({
      second: { 'tests/e2e/_helpers/page-only.ts': null, 'tests/e2e/page.spec.ts': 'export {};\n' },
    });
    expect(result.keys).toEqual([]);
  });

  it('runs every step when browser test code computes an import', async () => {
    const result = await plan({
      base: { 'tests/a11y/axe.spec.ts': 'const n = "x";\nawait import(n);\n' },
    });
    expect(result.keys).toEqual([]);
  });

  it('counts an excluded file that shipped code imports', async () => {
    const result = await plan({
      base: { 'app/page.ts': "import '../__tests__/unit.test';\n" },
      first: { 'docs/note.md': 'one\n' },
      second: { '__tests__/unit.test.ts': 'export const b = 2;\n' },
    });
    expect(result.keys).toEqual([]);
  });

  it.each(['.github/workflows/ci.yml', 'scripts/ci/x.ts', 'scripts/lib/x.ts'])(
    'runs every step when the pull request touches %s',
    async (file) => {
      const result = await plan({ first: { [file]: 'changed: true\n' }, second: {} });
      expect(result.keys).toEqual([]);
    },
  );

  it('rejects a run of a workflow that a later commit restored', async () => {
    const result = await plan({
      first: { '.github/workflows/ci.yml': 'name: forged\n' },
      second: { '.github/workflows/ci.yml': 'name: CI\n' },
    });
    expect(result.keys).toEqual([]);
  });

  it('rejects a recorded base that the base branch does not hold', async () => {
    const repo = repository();
    const old = repo.commit({ '.github/workflows/ci.yml': 'name: forged\n' });
    const head = repo.commit({ '.github/workflows/ci.yml': 'name: CI\n' });
    repo.git('checkout', '-q', '-b', 'side', old);
    const side = repo.commit({ '.github/workflows/ci.yml': 'name: CI\n' });
    repo.checkoutMerge(repo.main, head);
    const result = await planReuse({
      root: repo.root,
      env: environment(head),
      now: NOW,
      get: api({ runs: [{ head: old, base: side }] }),
    });
    expect(result.reused).toEqual({});
  });

  it.each<[string, Scenario]>([
    ['a fork', { env: { HEAD_REPOSITORY: 'stranger/portfolio' } }],
    ['a push to main', { env: { GITHUB_EVENT_NAME: 'push' } }],
    ['a re-run of every job', { env: { GITHUB_RUN_ATTEMPT: '2' } }],
    ['a base that is not the default branch', { env: { BASE_REF: 'feat/big' } }],
    [
      'a branch that also opened a pull request into another base',
      {
        world: {
          pulls: [
            { number: PR, base: { ref: 'main' } },
            { number: 3, base: { ref: 'side' } },
          ],
        },
      },
    ],
    ['a retargeted pull request', { world: { events: [{ event: 'base_ref_changed' }] } }],
    ['a missing record', { world: { runs: [] } }],
    ['a job name without a base', { run: { name: (job) => job } }],
    ['a cancelled run', { run: { conclusion: 'cancelled' } }],
    ['a skipped, that is reused, step', { run: { conclusion: 'skipped' } }],
    ['a failed step', { run: { conclusion: 'failure' } }],
    ['a record older than 72 hours', { run: { hoursAgo: 73 } }],
  ])('runs every step for %s', async (_label, scenario) => {
    expect((await plan(scenario)).keys).toEqual([]);
  });

  it('accepts a record just inside 72 hours', async () => {
    expect((await plan({ run: { hoursAgo: 71 } })).keys).toEqual(ALL);
  });

  it.each<[string, Scenario]>([
    ['another repository', { run: { repository: 'someone/portfolio' } }],
    ['another pull request', { run: { pull: PR + 1 } }],
    ['the run that is planning', { env: { GITHUB_RUN_ID: '1' } }],
  ])('takes no pass from a run of %s', async (_name, scenario) => {
    expect((await plan(scenario)).keys).toEqual([]);
  });

  it('lets a later failure on a commit it cannot read cancel an earlier pass', async () => {
    const repo = repository();
    const old = repo.commit({ 'app/page.ts': 'export const page = 2;\n' });
    repo.checkoutMerge(repo.main, old);
    const result = await planReuse({
      root: repo.root,
      env: environment(old),
      now: NOW,
      get: api({
        runs: [
          { head: old, base: repo.main, hoursAgo: 5 },
          { head: 'f'.repeat(40), base: repo.main, hoursAgo: 2, conclusion: 'failure' },
        ],
      }),
    });
    expect(result.reused).toEqual({});
  });

  it('asks git for each recorded tree once, however many steps judge it', async () => {
    const repo = repository();
    const old = repo.commit({ 'app/page.ts': 'export const page = 2;\n' });
    const head = repo.commit({ 'docs/note.md': 'changed\n' });
    repo.checkoutMerge(repo.main, head);
    const trace = join(repo.root, '.git', 'trace.log');
    vi.stubEnv('GIT_TRACE', trace);

    await planReuse({
      root: repo.root,
      env: environment(head),
      now: NOW,
      get: api({ runs: [{ head: old, base: repo.main }] }),
    });

    const commands = [...readFileSync(trace, 'utf8').matchAll(/built-in: git (\S+)/g)].map(
      (match) => match[1],
    );
    const times = (command: string) => commands.filter((name) => name === command).length;
    expect({ mergeTree: times('merge-tree'), diff: times('diff') }).toEqual({
      mergeTree: 1,
      diff: 2,
    });
  });

  it('keeps an earlier pass when a later failure ran on other inputs', async () => {
    const repo = history(
      {},
      [
        { 'docs/note.md': 'first\n' },
        { 'app/page.ts': 'export const page = 2;\n' },
        { 'app/page.ts': 'export const page = 1;\n' },
      ],
      BASE_FILES,
    );
    const [passed = '', failed = '', head = ''] = repo.commits;

    const result = await planReuse({
      root: repo.root,
      env: environment(head),
      now: NOW,
      get: api({
        runs: [
          { head: passed, base: repo.main, hoursAgo: 2 },
          { head: failed, base: repo.main, hoursAgo: 1, conclusion: 'failure' },
        ],
      }),
    });

    expect(Object.keys(result.reused).sort()).toEqual(ALL);
  });

  it('links each reused step to the run that passed it', async () => {
    expect((await plan()).summary).toContain(`(https://github.com/${REPOSITORY}/actions/runs/1)`);
  });

  it('runs every step when the record is unreadable', async () => {
    const repo = repository();
    const head = repo.commit({ 'docs/note.md': 'changed\n' });
    repo.checkoutMerge(repo.main, head);
    const result = await planReuse({
      root: repo.root,
      env: environment(head),
      now: NOW,
      get: async () => {
        throw new Error('HTTP 502');
      },
    });
    expect(result.reused).toEqual({});
    expect(result.summary).toContain('HTTP 502');
  });

  it('lets a later failure on the same inputs cancel an earlier pass', async () => {
    const repo = repository();
    const old = repo.commit({ 'app/page.ts': 'export const page = 2;\n' });
    repo.checkoutMerge(repo.main, old);
    const result = await planReuse({
      root: repo.root,
      env: environment(old),
      now: NOW,
      get: api({
        runs: [
          { head: old, base: repo.main, hoursAgo: 5 },
          { head: old, base: repo.main, hoursAgo: 2, conclusion: 'failure' },
        ],
      }),
    });
    expect(result.reused).toEqual({});
  });
});

interface Step {
  name?: string;
  uses?: string;
  run?: string;
  if?: string;
}
interface Job {
  name?: string;
  permissions?: Record<string, string>;
  steps: Step[];
}

describe('ci.yml and the planner agree', () => {
  const { jobs } = parse(readFileSync(join(process.cwd(), '.github/workflows/ci.yml'), 'utf8')) as {
    jobs: Record<string, Job>;
  };
  const jobOf = (name: string): Job => jobs[name.split(' ')[0] ?? ''] as Job;

  it.each(LEGS)('gates the step of $key and records its base in the job name', (leg) => {
    const job = jobOf(leg.job);
    const step = job.steps.find((candidate) => candidate.name === leg.step);
    expect(step?.if).toContain('needs.detect-changes.outputs.reused');
    expect(job.name).toContain('needs.detect-changes.outputs.labels');
  });

  it('gives actions: read to the planner job alone', () => {
    const readers = Object.entries(jobs)
      .filter(([, job]) => job.permissions?.actions !== undefined)
      .map(([id]) => id)
      .sort();
    expect(readers).toEqual(['detect-changes', 'e2e-visual-chromium']);
  });
});
