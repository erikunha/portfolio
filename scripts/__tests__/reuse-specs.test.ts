import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { planReuse } from '../ci/reuse-plan';
import {
  type ListShard,
  PAGE_JOBS,
  PAGE_STEPS,
  playwrightLister,
  type ShardQuery,
} from '../lib/reuse-specs';

const TIMEOUT_MS = 60_000;
const GIT_CONFIG = ['user.name=t', 'user.email=t@t.test', 'core.hooksPath=/dev/null'].flatMap(
  (entry) => ['-c', entry],
);
const NOW = Date.parse('2026-12-26T18:00:00Z');
const HOUR_MS = 3_600_000;
const REPOSITORY = 'owner/portfolio';
const BRANCH = 'fix/thing';
const PR = 7;
const PROJECTS = PAGE_JOBS.map((job) => job.project);

const SPEC_A = 'tests/e2e/a.spec.ts';
const SPEC_B = 'tests/e2e/b.spec.ts';
const SPEC_C = 'tests/e2e/journeys/c.spec.ts';
const SPEC_D = 'tests/e2e/layout/d.spec.ts';
const SPEC_READS = 'tests/e2e/reads.spec.ts';

const BASE_FILES: Record<string, string> = {
  'app/page.ts': 'export const page = 1;\n',
  '.github/workflows/ci.yml': 'name: CI\n',
  'docs/note.md': 'note\n',
  '__tests__/unit.test.ts': 'export {};\n',
  'tests/e2e/_helpers/shell.ts': 'export const shell = 1;\n',
  'tests/e2e/_helpers/wrapper.ts': "export * from './shell';\n",
  'tests/e2e/_helpers/words.ts': 'export const words = 1;\n',
  'tests/e2e/_helpers/reader.ts': "import { readFileSync } from 'node:fs';\n",
  'tests/e2e/_helpers/inp-only.ts': 'export const inpOnly = 1;\n',
  'tests/e2e/fixtures/feed.json': '{}\n',
  [SPEC_A]: "import './_helpers/shell';\n",
  [SPEC_B]: "import './_helpers/words';\n",
  [SPEC_C]: "import '../_helpers/wrapper';\n",
  [SPEC_D]: 'export {};\n',
  [SPEC_READS]: "import './_helpers/reader';\n",
  'tests/inp/inp.spec.ts': "import '../e2e/_helpers/inp-only';\n",
};

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

type Files = Record<string, string | null>;

function temporary(): string {
  const root = mkdtempSync(join(tmpdir(), 'reuse-specs-'));
  roots.push(root);
  return root;
}

function write(root: string, files: Files): void {
  for (const [file, text] of Object.entries(files)) {
    if (text === null) unlinkSync(join(root, file));
    else {
      mkdirSync(dirname(join(root, file)), { recursive: true });
      writeFileSync(join(root, file), text);
    }
  }
}

function repository(base: Files = {}) {
  const root = temporary();
  const git = (...args: string[]): string =>
    execFileSync('git', [...GIT_CONFIG, ...args], { cwd: root, encoding: 'utf8' }).trim();
  const commit = (files: Files): string => {
    write(root, files);
    git('add', '-A');
    git('commit', '-q', '--allow-empty', '-m', 'c');
    return git('rev-parse', 'HEAD');
  };
  git('init', '-q', '-b', 'main');
  const main = commit({ ...BASE_FILES, ...base });
  git('checkout', '-q', '-b', BRANCH);
  const checkoutMerge = (baseSha: string, head: string): void => {
    git('checkout', '-q', '--detach', baseSha);
    git('merge', '-q', '--no-ff', '-m', 'merge', head);
  };
  return { root, git, commit, main, checkoutMerge };
}

interface Verdict {
  main?: string;
  timed?: string;
}

interface Run {
  head: string;
  base: string;
  hoursAgo?: number;
  verdicts?: Record<string, Verdict | null>;
  rename?: (name: string) => string;
  stepNames?: (step: string) => string;
  earlierAttempts?: Partial<Run>[];
}

const jobName = (project: string, shard: string | null): string =>
  `e2e-functional (${project}${shard === null ? '' : `, ${shard}`})`;

function pageJobs(run: Run) {
  const completed = new Date(NOW - (run.hoursAgo ?? 1) * HOUR_MS).toISOString();
  return PAGE_JOBS.flatMap(({ project, shards }) =>
    shards.flatMap((shard, index) => {
      const name = jobName(project, shard);
      const verdict = run.verdicts?.[name];
      if (verdict === null) return [];
      const steps = [
        { name: PAGE_STEPS.main, conclusion: verdict?.main ?? 'success' },
        {
          name: PAGE_STEPS.timed,
          conclusion: verdict?.timed ?? (index === 0 ? 'success' : 'skipped'),
        },
      ].map((step) => ({ ...step, name: run.stepNames?.(step.name) ?? step.name }));
      return [
        {
          name: `${run.rename?.(name) ?? name} [base ${run.base}]`,
          completed_at: completed,
          steps,
        },
      ];
    }),
  );
}

function api(runs: Run[], headRepository = REPOSITORY) {
  return async (path: string): Promise<unknown> => {
    const jobsOf = /actions\/runs\/(\d+)\/jobs/.exec(path);
    if (jobsOf) {
      const run = runs[Number(jobsOf[1]) - 1];
      if (!run) throw new Error('no such run');
      const attempts = (run.earlierAttempts ?? []).map((attempt) => ({ ...run, ...attempt }));
      const jobs = [...attempts, run].flatMap(pageJobs);
      return { total_count: jobs.length, jobs };
    }
    if (path.includes('/actions/workflows/ci.yml/runs')) {
      return {
        workflow_runs: runs.map((run, index) => ({
          id: index + 1,
          head_sha: run.head,
          head_repository: { full_name: headRepository },
          pull_requests: [{ number: PR }],
        })),
      };
    }
    if (path.includes('/pulls?')) return [{ number: PR, base: { ref: 'main' } }];
    if (path.includes('/issues/')) return [];
    throw new Error(`unexpected ${path}`);
  };
}

function lister(shards: Record<string, string[]> = {}) {
  const asked: ShardQuery[] = [];
  const list: ListShard = async (query) => {
    asked.push(query);
    const files = shards[`${query.project} ${query.timed ? 'timed' : (query.shard ?? '')}`.trim()];
    if (!files) throw new Error(`unexpected listing of ${query.project} ${query.shard}`);
    return files;
  };
  return { list, asked };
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
  base?: Files;
  first?: Files;
  second?: Files;
  run?: Partial<Run>;
  env?: Record<string, string>;
  shards?: Record<string, string[]>;
  noList?: boolean;
  forked?: boolean;
  list?: ListShard;
}

async function plan(scenario: Scenario = {}) {
  const { base, first, second, run, env, shards, noList, forked } = scenario;
  const repo = repository(base);
  const old = repo.commit(first ?? { 'app/page.ts': 'export const page = 2;\n' });
  const head = repo.commit(second ?? { 'docs/note.md': 'changed\n' });
  repo.checkoutMerge(repo.main, head);
  const fake = lister(shards);
  const { asked } = fake;
  const list = scenario.list ?? fake.list;
  const repositoryName = forked ? 'someone/fork' : REPOSITORY;
  const result = await planReuse({
    root: repo.root,
    env: environment(head, { HEAD_REPOSITORY: repositoryName, ...env }),
    now: NOW,
    get: api([{ head: old, base: repo.main, ...run }]),
    list: noList ? null : list,
  });
  const reusedProjects = PROJECTS.filter((project) => result.skip[project]);
  return { ...result, reusedProjects, asked, old, main: repo.main };
}

type Result = Awaited<ReturnType<typeof plan>>;

const selected = (result: Result, project = 'chromium'): string[] =>
  result.pages[project]?.split(' ') ?? [];

function expectEverything(result: Result): void {
  expect(result.pages).toEqual({});
  expect(result.reusedProjects).toEqual([]);
}

const failed = (project: string, shard: string | null): Partial<Run> => ({
  verdicts: { [jobName(project, shard)]: { main: 'failure' } },
});

describe('page spec selection', { timeout: TIMEOUT_MS }, () => {
  it('reuses every page project on an equal tree and says from where', async () => {
    const result = await plan({ second: {} });
    const sha = result.old.slice(0, 8);

    expect(result.reusedProjects).toEqual(PROJECTS);
    expect(result.pages).toEqual({});
    expect(result.notes.chromium).toBe(
      `reused from ${sha}: https://github.com/${REPOSITORY}/actions/runs/1`,
    );
    expect(result.labels.chromium).toBe(` [base ${result.main}] reused from ${sha}`);
    expect(result.summary).toContain(`chromium reused from ${sha}`);
  });

  it('runs only the specs that read files when no spec is reached', async () => {
    const result = await plan();

    expect(selected(result)).toEqual([SPEC_READS]);
    expect(result.labels.chromium).toBe(
      ` [base ${result.main}] in part reused from ${result.old.slice(0, 8)}`,
    );
    expect(result.summary).toContain('chromium runs 1 of 5 spec files');
  });

  it('runs every spec whose imports reach a changed helper', async () => {
    const result = await plan({
      second: { 'tests/e2e/_helpers/shell.ts': 'export const shell = 2;\n' },
    });

    expect(selected(result, 'webkit-mobile')).toEqual([SPEC_A, SPEC_C, SPEC_READS]);
  });

  it('runs a changed spec and a new spec', async () => {
    const added = 'tests/e2e/new.spec.ts';
    const result = await plan({
      second: { [SPEC_D]: 'export const d = 2;\n', [added]: 'export {};\n' },
    });

    expect(selected(result)).toEqual([SPEC_D, added, SPEC_READS].sort());
  });

  it('runs a failed shard by name even though nothing reaches it', async () => {
    const result = await plan({
      second: {},
      run: failed('webkit-desktop', '2/3'),
      shards: { 'webkit-desktop 2/3': [SPEC_D] },
    });

    expect(selected(result, 'webkit-desktop')).toEqual([SPEC_D]);
    expect(result.reusedProjects).toEqual(PROJECTS.filter((name) => name !== 'webkit-desktop'));
    expect(result.asked).toEqual([
      {
        tree: expect.stringMatching(/^[0-9a-f]{40}$/),
        project: 'webkit-desktop',
        shard: '2/3',
        weights: '28:40:32',
        timed: false,
      },
    ]);
  });

  it('judges a file that moved to another shard by its name', async () => {
    const result = await plan({
      second: { 'tests/e2e/0.spec.ts': 'export {};\n' },
      run: failed('chromium', '2/2'),
      shards: { 'chromium 2/2': [SPEC_C] },
    });

    expect(selected(result)).toEqual(['tests/e2e/0.spec.ts', SPEC_C, SPEC_READS]);
  });

  it('lists the timed tests too when the timed step failed', async () => {
    const result = await plan({
      second: {},
      run: { verdicts: { [jobName('chromium', '1/2')]: { timed: 'failure' } } },
      shards: { 'chromium timed': [SPEC_B] },
    });

    expect(selected(result)).toEqual([SPEC_B]);
  });

  it.each<[string, Verdict | null]>([
    ['cancelled', { main: 'cancelled', timed: 'cancelled' }],
    ['skipped', { main: 'skipped', timed: 'skipped' }],
    ['missing', null],
  ])('treats a %s shard as not proven', async (_case, verdict) => {
    const result = await plan({
      second: {},
      run: { verdicts: { [jobName('webkit-mobile', '3/3')]: verdict } },
      shards: { 'webkit-mobile 3/3': [SPEC_A] },
    });

    expect(selected(result, 'webkit-mobile')).toEqual([SPEC_A]);
  });

  it('runs a project whole when the selection holds every spec', async () => {
    const result = await plan({
      second: {},
      run: failed('chromium-mobile', null),
      shards: { 'chromium-mobile': [SPEC_A, SPEC_B, SPEC_C, SPEC_D, SPEC_READS] },
    });

    expect(result.pages['chromium-mobile']).toBeUndefined();
    expect(result.skip['chromium-mobile']).toBeUndefined();
    expect(result.summary).toContain('chromium-mobile runs every spec file');
  });

  it.each<[string, Scenario]>([
    ['one app file changed', { second: { 'app/page.ts': 'export const page = 3;\n' } }],
    ['a fixture changed', { second: { 'tests/e2e/fixtures/feed.json': '[]\n' } }],
    ['a spec was deleted', { second: { [SPEC_D]: null } }],
    [
      'a spec was renamed',
      { second: { [SPEC_D]: null, 'tests/e2e/layout/e.spec.ts': 'export {};\n' } },
    ],
    [
      'a changed helper has no importer',
      { second: { 'tests/e2e/_helpers/orphan.ts': 'export {};\n' } },
    ],
    [
      'test code computes an import',
      { second: { [SPEC_D]: "const name = 'x';\nawait import(name);\n" } },
    ],
    [
      'a spec reaches a computed import that did not change',
      {
        base: { [SPEC_B]: "const name = 'x';\nawait import(name);\n" },
        second: { [SPEC_D]: 'export const d = 2;\n' },
      },
    ],
    ['the workflow changed', { first: { '.github/workflows/ci.yml': 'name: other\n' } }],
    ['a CI script changed', { first: { 'scripts/ci/x.ts': 'export {};\n' } }],
    ['a CI library changed', { first: { 'scripts/lib/x.ts': 'export {};\n' } }],
    ['the pull request comes from a fork', { forked: true }],
    ['every job is run again', { env: { GITHUB_RUN_ATTEMPT: '2' } }],
    ['the record is older than 72 hours', { run: { hoursAgo: 73 } }],
    ['the recorded base is not on the base branch', { run: { base: 'f'.repeat(40) } }],
    [
      'the record ran a selection, not the whole suite',
      {
        run: {
          stepNames: (step) =>
            step === PAGE_STEPS.main ? PAGE_STEPS.selected : PAGE_STEPS.selectedTimed,
        },
      },
    ],
    [
      'every page job was cancelled',
      {
        run: {
          verdicts: Object.fromEntries(
            PAGE_JOBS.flatMap(({ project, shards }) =>
              shards.map((shard) => [
                jobName(project, shard),
                { main: 'cancelled', timed: 'cancelled' },
              ]),
            ),
          ),
        },
      },
    ],
    ['the record has no page job', { run: { rename: (name) => `other ${name}` } }],
  ])('runs every spec when %s', async (_case, scenario) => {
    expectEverything(await plan(scenario));
  });

  it('says why each project runs when nothing at all is reused', async () => {
    const result = await plan({ second: { 'app/page.ts': 'export const page = 3;\n' } });

    for (const project of PROJECTS) {
      expect(result.summary).toContain(
        `${project} runs every spec file: app/page.ts can reach every page spec`,
      );
    }
  });

  it('runs a project whole when the record used another shard layout', async () => {
    const result = await plan({
      second: {},
      run: { rename: (name) => name.replace('chromium, 2/2', 'chromium, 2/4') },
    });

    expect(result.reusedProjects).toEqual(PROJECTS.filter((name) => name !== 'chromium'));
    expect(result.pages).toEqual({});
  });

  it('asks for an install when a failed shard cannot be listed yet', async () => {
    const result = await plan({ second: {}, run: failed('chromium', '2/2'), noList: true });

    expect(result.install).toBe(true);
    expect(result.pages.chromium).toBeUndefined();
    expect(result.skip.chromium).toBeUndefined();
    expect(result.reusedProjects).toEqual(PROJECTS.filter((name) => name !== 'chromium'));
  });

  it('lists every shard that did not pass at the same time', async () => {
    let waiting = 0;
    let most = 0;
    const list: ListShard = async () => {
      waiting += 1;
      most = Math.max(most, waiting);
      await new Promise((resolve) => setImmediate(resolve));
      waiting -= 1;
      return [SPEC_D];
    };
    const verdicts = Object.fromEntries(
      [jobName('chromium', '2/2'), jobName('webkit-desktop', '2/3')].map((name) => [
        name,
        { main: 'failure' },
      ]),
    );

    await plan({ second: {}, run: { verdicts }, list });

    expect(most).toBe(2);
  });

  it('asks for no install when every shard passed', async () => {
    expect((await plan({ second: {}, noList: true })).install).toBe(false);
  });

  it.each<[string, string[] | undefined]>([
    ['the listing fails', undefined],
    ['the listing is empty', []],
    ['a listed file is not a page spec', ['tests/e2e/gone.spec.ts']],
  ])('runs a project whole when %s', async (_case, files) => {
    const result = await plan({
      second: {},
      run: failed('chromium', '2/2'),
      shards: files ? { 'chromium 2/2': files } : {},
    });

    expect(result.pages).toEqual({});
    expect(result.skip.chromium).toBeUndefined();
  });

  it('runs a project whole when a spec path cannot be passed to Playwright', async () => {
    const result = await plan({ second: { 'tests/e2e/(x).spec.ts': 'export {};\n' } });

    expectEverything(result);
  });
});

function workflowPageJobs(labels: Record<string, string>) {
  const { jobs } = parse(
    readFileSync(join(import.meta.dirname, '../../.github/workflows/ci.yml'), 'utf8'),
  ) as { jobs: Record<string, Job> };
  const job = jobs['e2e-functional'] as Job;
  const matrix = job.strategy?.matrix;
  const legs: { project: string; shard?: string }[] = [
    ...(matrix?.project ?? []).map((project) => ({ project })),
    ...(matrix?.include ?? []),
  ];
  return legs
    .filter(({ project }) => !project.endsWith('-components'))
    .map(({ project, shard }) => ({
      name: job.name.replaceAll(/\$\{\{(.*?)\}\}/g, (_match, expression: string) => {
        const text = expression.trim();
        if (text === 'matrix.project') return project;
        if (text.startsWith('matrix.shard &&')) return shard ? `, ${shard}` : '';
        if (text.includes('outputs.labels')) return labels[project] ?? '';
        throw new Error(`unknown expression in the job name: ${text}`);
      }),
      completed_at: new Date(NOW - HOUR_MS).toISOString(),
      steps: [PAGE_STEPS.main, PAGE_STEPS.timed].map((name) => ({ name, conclusion: 'success' })),
    }));
}

const asSelected = (step: string): string =>
  step === PAGE_STEPS.main ? PAGE_STEPS.selected : PAGE_STEPS.selectedTimed;

interface Sequence {
  shards?: Record<string, string[]>;
  earlier?: Partial<Run>;
  last?: Files;
}

async function afterARemovedDoc(later: Partial<Run>, sequence: Sequence = {}) {
  const { shards, earlier, last = { 'docs/extra.md': null } } = sequence;
  const repo = repository();
  const first = repo.commit({ 'app/page.ts': 'export const page = 2;\n' });
  const second = repo.commit({ 'docs/extra.md': 'extra\n' });
  const head = repo.commit(last);
  repo.checkoutMerge(repo.main, head);
  const { list, asked } = lister(shards);
  const result = await planReuse({
    root: repo.root,
    env: environment(head),
    now: NOW,
    get: api([
      { head: first, base: repo.main, hoursAgo: 2, ...earlier },
      { head: second, base: repo.main, hoursAgo: 1, ...later },
    ]),
    list,
  });
  return { ...result, asked, first };
}

describe('a failure newer than the record used', { timeout: TIMEOUT_MS }, () => {
  it('runs the specs of a newer failed shard whose tree cannot be reused', async () => {
    const result = await afterARemovedDoc(failed('chromium', '2/2'), {
      shards: { 'chromium 2/2': [SPEC_D] },
    });

    expect(result.pages.chromium).toBe(SPEC_D);
    expect(result.asked.map(({ project, shard }) => `${project} ${shard}`)).toEqual([
      'chromium 2/2',
    ]);
    expect(result.skip['webkit-mobile']).toBe(true);
  });

  it('runs a project whole when a newer selected run failed', async () => {
    const result = await afterARemovedDoc({
      ...failed('chromium', '2/2'),
      stepNames: asSelected,
    });

    expect(result.pages.chromium).toBeUndefined();
    expect(result.skip.chromium).toBeUndefined();
    expect(result.summary).toContain('chromium runs every spec file: a later selected run failed');
    expect(result.skip['webkit-mobile']).toBe(true);
  });

  it('selects again once a full run has passed after a failed selected run', async () => {
    const result = await afterARemovedDoc(
      {},
      {
        earlier: { ...failed('chromium', '2/2'), stepNames: asSelected },
        last: { 'docs/note.md': 'changed\n' },
      },
    );

    expect(result.pages.chromium).toBe(SPEC_READS);
  });

  it('selects again once a rerun of the failed selected shard passed', async () => {
    const result = await afterARemovedDoc({
      stepNames: asSelected,
      earlierAttempts: [{ hoursAgo: 1.5, ...failed('chromium', '2/2') }],
    });

    expect(result.skip.chromium).toBe(true);
  });

  it('keeps the older record when the newer selected run passed', async () => {
    const result = await afterARemovedDoc({ stepNames: asSelected });

    expect(result.notes.chromium).toContain(`reused from ${result.first.slice(0, 8)}`);
    expect(result.skip.chromium).toBe(true);
  });

  it('runs a project whole when a newer failure has a base the branch does not hold', async () => {
    const result = await afterARemovedDoc({ ...failed('chromium', '2/2'), base: 'f'.repeat(40) });

    expect(result.pages.chromium).toBeUndefined();
    expect(result.skip.chromium).toBeUndefined();
  });
});

describe('the record the planner writes and reads back', { timeout: TIMEOUT_MS }, () => {
  it('selects from a run that reused nothing, after an app change', async () => {
    const repo = repository();
    const records: { head: string; jobs: ReturnType<typeof workflowPageJobs> }[] = [];
    const get = async (path: string): Promise<unknown> => {
      const jobsOf = /actions\/runs\/(\d+)\/jobs/.exec(path);
      if (jobsOf) {
        const jobs = records[Number(jobsOf[1]) - 1]?.jobs ?? [];
        return { total_count: jobs.length, jobs };
      }
      if (path.includes('/actions/workflows/ci.yml/runs')) {
        return {
          workflow_runs: records.map((record, index) => ({
            id: index + 1,
            head_sha: record.head,
            head_repository: { full_name: REPOSITORY },
            pull_requests: [{ number: PR }],
          })),
        };
      }
      if (path.includes('/pulls?')) return [{ number: PR, base: { ref: 'main' } }];
      return [];
    };
    const push = async (files: Files) => {
      repo.git('checkout', '-q', BRANCH);
      const head = repo.commit(files);
      repo.checkoutMerge(repo.main, head);
      const result = await planReuse({
        root: repo.root,
        env: environment(head),
        now: NOW,
        get,
        list: lister().list,
      });
      records.push({ head, jobs: workflowPageJobs(result.labels) });
      return { ...result, head };
    };

    // behavioral-test-allow: writes the file into a temporary repository, reads no application source
    const first = await push({ 'app/page.ts': 'export const page = 2;\n' });
    // behavioral-test-allow: writes the file into a temporary repository, reads no application source
    const second = await push({ 'app/page.ts': 'export const page = 3;\n' });
    const third = await push({ 'docs/note.md': 'changed\n' });

    expect([first.pages, second.pages]).toEqual([{}, {}]);
    for (const project of PROJECTS) {
      expect(second.labels[project]).toBe(` [base ${repo.main}]`);
      expect(third.pages[project]).toBe(SPEC_READS);
      expect(third.notes[project]).toContain(`reused from ${second.head.slice(0, 8)}`);
    }
  });
});

const FAKE_PLAYWRIGHT = `#!/usr/bin/env node
const { readFileSync } = require('node:fs');
const specs = readFileSync('tests/e2e/listed.txt', 'utf8').trim().split('\\n');
process.stdout.write(JSON.stringify({
  config: { rootDir: process.cwd() + '/tests' },
  errors: Object.keys(process.env).filter((key) => /^(GITHUB|ACTIONS|RUNNER)_|TOKEN/.test(key)),
  suites: specs.map((file) => ({ file, specs: [] })),
}));
`;

describe('playwrightLister', { timeout: TIMEOUT_MS }, () => {
  it('lists a shard from the files of the old tree, with no runner file or token', async () => {
    const repo = repository();
    const old = repo.commit({ 'tests/e2e/listed.txt': 'e2e/a.spec.ts\ne2e/b.spec.ts\n' });
    repo.commit({ 'tests/e2e/listed.txt': 'e2e/b.spec.ts\n' });
    const modules = temporary();
    write(modules, { 'node_modules/.bin/playwright': FAKE_PLAYWRIGHT });
    chmodSync(join(modules, 'node_modules/.bin/playwright'), 0o755);
    symlinkSync(join(modules, 'node_modules'), join(repo.root, 'node_modules'));

    const list = playwrightLister(repo.root, {
      ...process.env,
      GH_TOKEN: 'x',
      GITHUB_TOKEN: 'x',
      GITHUB_OUTPUT: '/tmp/output',
      GITHUB_ENV: '/tmp/env',
      GITHUB_PATH: '/tmp/path',
      ACTIONS_RUNTIME_TOKEN: 'x',
    });

    await expect(
      list?.({ tree: old, project: 'chromium', shard: '1/2', weights: '46:54', timed: false }),
    ).resolves.toEqual([SPEC_A, SPEC_B]);
  });

  it('lists a real shard of this repository with the installed Playwright', async () => {
    const root = join(import.meta.dirname, '../..');
    const tracked = execFileSync('git', ['ls-files', 'tests/e2e'], { cwd: root, encoding: 'utf8' });
    const webkit = PAGE_JOBS.find((job) => job.project === 'webkit-desktop');

    const listed = await playwrightLister(
      root,
      process.env,
    )?.({
      tree: 'HEAD',
      project: 'webkit-desktop',
      shard: '2/3',
      weights: webkit?.weights ?? '',
      timed: false,
    });

    expect(listed?.length).toBeGreaterThan(0);
    expect(tracked.split('\n')).toEqual(expect.arrayContaining(listed ?? []));
  });

  it('is unavailable before the dependencies are installed', () => {
    expect(playwrightLister(temporary(), process.env)).toBeNull();
  });
});

interface Step {
  id?: string;
  name?: string;
  run?: string;
  if?: string;
  env?: Record<string, string>;
  uses?: string;
  with?: Record<string, string>;
  'continue-on-error'?: boolean;
  'timeout-minutes'?: number;
}
interface Job {
  name: string;
  outputs?: Record<string, string>;
  steps: Step[];
  'timeout-minutes'?: number;
  strategy?: { matrix: { project: string[]; include: { project: string; shard: string }[] } };
}

describe('the workflow and the page planner', () => {
  const { jobs } = parse(
    readFileSync(join(import.meta.dirname, '../../.github/workflows/ci.yml'), 'utf8'),
  ) as { jobs: Record<string, Job> };
  const functional = jobs['e2e-functional'] as Job;
  const planner = jobs['detect-changes'] as Job;
  const step = (name: string): Step =>
    functional.steps.find((entry) => entry.name === name) as Step;

  it('plans the same page projects and shards as the matrix', () => {
    const matrix = functional.strategy?.matrix;
    const expected = [
      ...(matrix?.project ?? [])
        .filter((project) => !project.endsWith('-components'))
        .map((project) => ({ project, shard: null })),
      ...(matrix?.include ?? []),
    ];
    const planned = PAGE_JOBS.flatMap(({ project, shards }) =>
      shards.map((shard) => ({ project, shard })),
    );
    const key = (leg: { project: string; shard: string | null }) => `${leg.project} ${leg.shard}`;

    expect(planned.map(key).sort()).toEqual(expected.map(key).sort());
  });

  it('lists shards with the weights the workflow runs them with', () => {
    const weights = step(PAGE_STEPS.main).env?.PWTEST_SHARD_WEIGHTS ?? '';
    for (const job of PAGE_JOBS.filter((entry) => entry.weights !== '')) {
      expect(weights).toContain(`'${job.weights}'`);
    }
  });

  it.each([
    [PAGE_STEPS.main, '!needs.detect-changes.outputs.pages'],
    [PAGE_STEPS.timed, '!needs.detect-changes.outputs.pages'],
    [PAGE_STEPS.selected, 'needs.detect-changes.outputs.pages'],
    [PAGE_STEPS.selectedTimed, 'needs.detect-changes.outputs.pages'],
  ])('gates %s on the selection', (name, output) => {
    const condition = step(name)
      .if?.replaceAll('fromJSON(', '')
      .replaceAll(/ \|\| '\{\}'\)\[matrix\.project\]/g, '');

    expect(condition).toContain(output);
  });

  it('passes the selected files to both selected steps and allows a shard with none', () => {
    for (const name of [PAGE_STEPS.selected, PAGE_STEPS.selectedTimed]) {
      expect(step(name).env?.SPECS).toContain('needs.detect-changes.outputs.pages');
      expect(step(name).run).toContain('--pass-with-no-tests');
      expect(step(name).run).toContain('$SPECS');
    }
  });

  it.each([
    [PAGE_STEPS.main, PAGE_STEPS.selected],
    [PAGE_STEPS.timed, PAGE_STEPS.selectedTimed],
  ])('runs "%s" over chosen files with the same command', (full, chosen) => {
    expect(step(chosen).run).toBe(
      step(full).run?.replace('tests/e2e/', '--pass-with-no-tests $SPECS'),
    );
  });

  it('prints where a reused project passed', () => {
    expect(step(PAGE_STEPS.reused).env?.REUSED).toContain('needs.detect-changes.outputs.notes');
    expect(step(PAGE_STEPS.reused).run).toContain('$REUSED');
  });

  it('gives the install and the listing their own limits, so either one can fail', () => {
    const listing = planner.steps.filter(
      (entry) => entry.uses === './.github/actions/setup' || entry.id === 'relist',
    );
    const limits = listing.map((entry) => entry['timeout-minutes'] ?? Number.NaN);

    expect(listing.map((entry) => entry['continue-on-error'])).toEqual([true, true]);
    expect(limits.reduce((sum, minutes) => sum + minutes, 0)).toBeLessThan(
      planner['timeout-minutes'] ?? 0,
    );
  });

  it('installs and plans again only when the first pass asks for it', () => {
    const setup = planner.steps.find((entry) => entry.uses === './.github/actions/setup');
    const again = planner.steps.find((entry) => entry.id === 'relist');

    expect(setup?.with?.install).toContain('steps.reuse.outputs.install');
    expect(setup?.with?.cache).toBe(setup?.with?.install);
    expect(again?.if).toBe("steps.reuse.outputs.install == 'true'");
    expect(again?.env).toEqual(planner.steps.find((entry) => entry.id === 'reuse')?.env);
    for (const output of ['reused', 'skip', 'labels', 'pages', 'notes']) {
      expect(planner.outputs?.[output]).toContain(
        `steps.relist.outputs.${output} || steps.reuse.outputs.${output}`,
      );
    }
  });
});
