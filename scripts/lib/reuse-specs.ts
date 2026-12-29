import { execFile, execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { promisify } from 'node:util';
import type { Checkout, PageReach } from './reuse-inputs.ts';

const FULL_SHARD = '1/1';
const TIMED_TAG = '@timing';
const LIST_MAX_BYTES = 67_108_864;
const LISTING_VARIABLES = ['PATH', 'HOME', 'TMPDIR'] as const;
const execFileAsync = promisify(execFile);
const PLAYWRIGHT_ARGUMENT = /^[\w./-]+$/;
const PAGE_JOB_NAME = /^e2e-functional \(([\w-]+)(?:, (\d+\/\d+))?\)$/;
const PASSED = 'success';
const FAILED = 'failure';
const DECIDING: ReadonlySet<string> = new Set([PASSED, FAILED]);

export const PAGE_STEPS = {
  main: 'Run functional e2e (tests/e2e specs)',
  timed: 'Run timed e2e specs alone (one worker, one shard)',
  selected: 'Run selected page specs',
  selectedTimed: 'Run selected timed page specs',
  reused: 'Reuse an earlier page pass',
} as const;

interface PageJob {
  project: string;
  shards: readonly (string | null)[];
  weights: string;
}

const WEBKIT_SHARDS = ['1/3', '2/3', '3/3'] as const;
const WEBKIT_WEIGHTS = '28:40:32';

export const PAGE_JOBS: readonly PageJob[] = [
  { project: 'chromium', shards: ['1/2', '2/2'], weights: '46:54' },
  { project: 'chromium-mobile', shards: [null], weights: '' },
  { project: 'webkit-desktop', shards: WEBKIT_SHARDS, weights: WEBKIT_WEIGHTS },
  { project: 'webkit-mobile', shards: WEBKIT_SHARDS, weights: WEBKIT_WEIGHTS },
];

export interface ShardQuery {
  tree: string;
  project: string;
  shard: string | null;
  weights: string;
  timed: boolean;
}

export type ListShard = (query: ShardQuery) => Promise<string[]>;

interface RecordedJob {
  name: string;
  base: string;
  completed: number;
  steps: { name: string; conclusion: string | null }[];
}

export interface RecordedRun {
  id: number;
  head: string;
  jobs: RecordedJob[];
}

export type ProjectPlan = { project: string } & (
  | { kind: 'every'; reason: string }
  | { kind: 'unlisted' }
  | { kind: 'selected'; files: string[]; run: number; head: string; total: number }
);

export interface PageRequest {
  runs: readonly RecordedRun[];
  checkout: Checkout;
  treeOf: (run: RecordedRun, base: string) => { comparable: boolean; tree: string | null };
  list: ListShard | null;
}

interface Shard {
  main: string | null;
  timed: string | null;
  completed: number;
}

interface Attempt {
  run: RecordedRun;
  base: string;
  shards: Map<string | null, Shard>;
  moved: boolean;
  completed: number;
}

export function conclusionsByStep(steps: RecordedJob['steps']): ReadonlyMap<string, string | null> {
  return new Map(steps.toReversed().map(({ name, conclusion }) => [name, conclusion]));
}

const isDeciding = (conclusion: string | null): boolean => DECIDING.has(conclusion ?? '');

function jobsOfProject(run: RecordedRun, project: string) {
  return [...run.jobs]
    .sort((a, b) => a.completed - b.completed)
    .flatMap(({ name, base, completed, steps }) => {
      const [, found, shard = null] = PAGE_JOB_NAME.exec(name) ?? [];
      if (found !== project) return [];
      const conclusions = conclusionsByStep(steps);
      const conclusionOf = (step: string): string | null => conclusions.get(step) ?? null;
      return [{ shard, base, completed, conclusionOf }];
    });
}

function attemptOf(run: RecordedRun, job: PageJob): Attempt | null {
  const shards = new Map<string | null, Shard>();
  let moved = false;
  let base = '';
  let completed = 0;
  for (const recorded of jobsOfProject(run, job.project)) {
    const main = recorded.conclusionOf(PAGE_STEPS.main);
    const timed = recorded.conclusionOf(PAGE_STEPS.timed);
    if (![main, timed].some(isDeciding)) continue;
    moved ||= !job.shards.includes(recorded.shard);
    shards.set(recorded.shard, { main, timed, completed: recorded.completed });
    base = recorded.base;
    completed = recorded.completed;
  }
  return shards.size === 0 ? null : { run, base, shards, moved, completed };
}

function lastSelectedFailure(runs: readonly RecordedRun[], job: PageJob): number {
  const failures = runs.flatMap((run) => {
    const latest = new Map<string | null, number>();
    for (const recorded of jobsOfProject(run, job.project)) {
      const conclusions = [PAGE_STEPS.selected, PAGE_STEPS.selectedTimed].map(
        recorded.conclusionOf,
      );
      if (!conclusions.some(isDeciding)) continue;
      latest.set(recorded.shard, conclusions.includes(FAILED) ? recorded.completed : 0);
    }
    return [...latest.values()];
  });
  return Math.max(0, ...failures);
}

function shardQueries(
  attempt: Attempt,
  job: PageJob,
  tree: string,
  owes: (conclusion: string | null) => boolean,
): ShardQuery[] {
  const query = { tree, project: job.project, weights: job.weights };
  return job.shards.flatMap((shard, index) => {
    const verdict = attempt.shards.get(shard);
    const queries: ShardQuery[] = [];
    if (owes(verdict?.main ?? null)) queries.push({ ...query, shard, timed: false });
    if (index === 0 && owes(verdict?.timed ?? null)) {
      queries.push({ ...query, shard: null, timed: true });
    }
    return queries;
  });
}

const notPassed = (conclusion: string | null): boolean => conclusion !== PASSED;
const hasFailed = (conclusion: string | null): boolean => conclusion === FAILED;

interface Baseline {
  attempt: Attempt;
  tree: string;
  reach: Extract<PageReach, { specs: string[] }>;
  owed: ShardQuery[];
}

function baselineOf(request: PageRequest, job: PageJob): Baseline | { reason: string } {
  const attempts = request.runs
    .flatMap((run) => attemptOf(run, job) ?? [])
    .sort((a, b) => b.completed - a.completed);
  let reason = 'no recorded run to compare with';
  const owed: ShardQuery[] = [];
  for (const attempt of attempts) {
    if (attempt.moved) return { reason: 'the record used another shard layout' };
    const { comparable, tree } = request.treeOf(attempt.run, attempt.base);
    if (!comparable || tree === null) {
      const failed = [...attempt.shards.values()].some(
        ({ main, timed }) => hasFailed(main) || hasFailed(timed),
      );
      if (failed) return { reason: 'a later failure is on a commit that cannot be read' };
      continue;
    }
    const reach = request.checkout.pageReach(tree);
    if ('specs' in reach) return { attempt, tree, reach, owed };
    reason = reach.everything;
    owed.push(...shardQueries(attempt, job, tree, hasFailed));
  }
  return { reason };
}

async function planProject(request: PageRequest, job: PageJob): Promise<ProjectPlan> {
  const { project } = job;
  const every = (reason: string): ProjectPlan => ({ project, kind: 'every', reason });
  const baseline = baselineOf(request, job);
  if ('reason' in baseline) return every(baseline.reason);
  const { attempt, tree, reach, owed } = baseline;
  if (lastSelectedFailure(request.runs, job) > attempt.completed) {
    return every('a later selected run failed, and which files it ran is not recorded');
  }
  const queries = [...shardQueries(attempt, job, tree, notPassed), ...owed];
  const { list } = request;
  if (queries.length > 0 && list === null) return { project, kind: 'unlisted' };
  const known = new Set(request.checkout.pageSpecs);
  const files = new Set(reach.specs);
  const listings = await Promise.all(queries.map(async (query) => (await list?.(query)) ?? []));
  for (const listed of listings) {
    if (listed.length === 0) return every('a shard that did not pass lists no spec file');
    const unknown = listed.find((file) => !known.has(file));
    if (unknown !== undefined) return every(`${unknown} is not a page spec of this checkout`);
    for (const file of listed) files.add(file);
  }
  const unsafe = [...files].find((file) => !PLAYWRIGHT_ARGUMENT.test(file));
  if (unsafe !== undefined) return every(`${unsafe} cannot be named on the command line`);
  if (files.size === known.size) return every('the selection holds every spec file');
  const { id: run, head } = attempt.run;
  return { project, kind: 'selected', files: [...files].sort(), run, head, total: known.size };
}

export function planPages(request: PageRequest): Promise<ProjectPlan[]> {
  return Promise.all(
    PAGE_JOBS.map(async (job): Promise<ProjectPlan> => {
      try {
        return await planProject(request, job);
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        return { project: job.project, kind: 'every', reason };
      }
    }),
  );
}

interface ListReport {
  config: { rootDir: string };
  errors: unknown[];
  suites: { file: string }[];
}

export function playwrightLister(root: string, env: NodeJS.ProcessEnv): ListShard | null {
  const modules = join(root, 'node_modules');
  if (!existsSync(join(modules, '.bin', 'playwright'))) return null;
  const inherited = Object.fromEntries(
    LISTING_VARIABLES.flatMap((name) => (env[name] === undefined ? [] : [[name, env[name]]])),
  ) as NodeJS.ProcessEnv;

  return async ({ tree, project, shard, weights, timed }) => {
    const directory = realpathSync(mkdtempSync(join(tmpdir(), 'old-tree-')));
    try {
      const index = { cwd: root, env: { ...inherited, GIT_INDEX_FILE: `${directory}/.index` } };
      execFileSync('git', ['read-tree', tree], index);
      execFileSync('git', ['checkout-index', '--all', `--prefix=${directory}/`], index);
      symlinkSync(modules, join(directory, 'node_modules'));
      const filter = timed
        ? [`--grep=${TIMED_TAG}`]
        : [`--grep-invert=${TIMED_TAG}`, `--shard=${shard ?? FULL_SHARD}`];
      const { stdout } = await execFileAsync(
        join(directory, 'node_modules', '.bin', 'playwright'),
        ['test', '--list', '--reporter=json', `--project=${project}`, ...filter, 'tests/e2e/'],
        {
          cwd: directory,
          encoding: 'utf8',
          maxBuffer: LIST_MAX_BYTES,
          env: { ...inherited, CI: 'true', PWTEST_SHARD_WEIGHTS: weights },
        },
      );
      const report = JSON.parse(stdout) as ListReport;
      if (report.errors.length > 0) throw new Error('the old tree does not list cleanly');
      return report.suites.map((suite) =>
        relative(directory, resolve(report.config.rootDir, suite.file)),
      );
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  };
}
