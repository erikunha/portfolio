import { appendFileSync } from 'node:fs';
import { gitText } from '../lib/git.ts';
import { isMain } from '../lib/is-main.ts';
import {
  changedFiles,
  inspectCheckout,
  LEGS,
  type Leg,
  protectedChanges,
} from '../lib/reuse-inputs.ts';

const PULL_REQUEST = 'pull_request';
const FIRST_ATTEMPT = '1';
const MAX_RECORD_AGE_HOURS = 72;
const MS_PER_HOUR = 3_600_000;
const PAGE_SIZE = 100;
const RUN_LIMIT = 30;
const SHORT_SHA = 8;
const REQUEST_TIMEOUT_MS = 10_000;
const RETARGET_EVENTS: ReadonlySet<string> = new Set([
  'base_ref_changed',
  'automatic_base_change_succeeded',
]);
const RECORD = /^(.+?) \[base ([0-9a-f]{40})\]/;
const DECIDING: ReadonlySet<string> = new Set(['success', 'failure']);
const LOG_PREFIX = '[reuse-plan]';

export interface PlanRequest {
  root: string;
  env: Record<string, string | undefined>;
  now: number;
  get: (path: string) => Promise<unknown>;
}

export interface Plan {
  reused: Record<string, string>;
  skip: Record<string, boolean>;
  labels: Record<string, string>;
  summary: string;
}

interface Run {
  id: number;
  head_sha: string;
  head_repository: { full_name: string } | null;
  pull_requests: { number: number }[];
}

interface Job {
  name: string;
  completed_at: string | null;
  steps?: { name: string; conclusion: string | null }[];
}

interface Outcome {
  leg: Leg;
  run: number;
  head: string;
  base: string;
  passed: boolean;
  completed: number;
}

const refuse = (reason: string): never => {
  throw new Error(reason);
};

function wholePage<T>(items: T[]): T[] {
  return items.length < PAGE_SIZE ? items : refuse('the record does not fit one page');
}

function succeeds(args: string[], cwd: string): string | null {
  try {
    return gitText(args, { cwd });
  } catch {
    return null;
  }
}

function requireEligible({ env }: PlanRequest): void {
  const { GITHUB_RUN_ATTEMPT, GITHUB_REPOSITORY, HEAD_REPOSITORY, BASE_REF, DEFAULT_BRANCH } = env;
  if (GITHUB_RUN_ATTEMPT !== FIRST_ATTEMPT) refuse('a re-run of every job runs everything');
  if (HEAD_REPOSITORY !== GITHUB_REPOSITORY) refuse('the pull request comes from a fork');
  if (BASE_REF !== DEFAULT_BRANCH) refuse('the base is not the default branch');
}

async function requireOneBase({ env, get }: PlanRequest): Promise<void> {
  const { GITHUB_REPOSITORY = '', HEAD_REF, DEFAULT_BRANCH } = env;
  const [owner] = GITHUB_REPOSITORY.split('/');
  const head = encodeURIComponent(`${owner}:${HEAD_REF}`);
  const pulls = wholePage(
    (await get(
      `repos/${GITHUB_REPOSITORY}/pulls?state=all&head=${head}&per_page=${PAGE_SIZE}`,
    )) as { number: number; base: { ref: string } }[],
  );
  if (pulls.some((pull) => pull.base.ref !== DEFAULT_BRANCH)) {
    refuse('this branch also opened a pull request into another base');
  }
  for (const pull of pulls) {
    const events = wholePage(
      (await get(
        `repos/${GITHUB_REPOSITORY}/issues/${pull.number}/events?per_page=${PAGE_SIZE}`,
      )) as { event: string }[],
    );
    if (events.some((entry) => RETARGET_EVENTS.has(entry.event))) {
      refuse(`pull request ${pull.number} changed its base`);
    }
  }
}

async function earlierRuns({ env, get }: PlanRequest): Promise<Run[]> {
  const { GITHUB_REPOSITORY, GITHUB_RUN_ID, HEAD_REF = '', PR_NUMBER } = env;
  const branch = encodeURIComponent(HEAD_REF);
  const { workflow_runs } = (await get(
    `repos/${GITHUB_REPOSITORY}/actions/workflows/ci.yml/runs?event=${PULL_REQUEST}&branch=${branch}&per_page=${RUN_LIMIT}`,
  )) as { workflow_runs: Run[] };
  return workflow_runs.filter(
    (run) =>
      String(run.id) !== GITHUB_RUN_ID &&
      run.head_repository?.full_name === GITHUB_REPOSITORY &&
      run.pull_requests.some((pull) => String(pull.number) === PR_NUMBER),
  );
}

async function outcomesOf({ env, get, now }: PlanRequest, run: Run): Promise<Outcome[]> {
  const { GITHUB_REPOSITORY } = env;
  const { jobs, total_count } = (await get(
    `repos/${GITHUB_REPOSITORY}/actions/runs/${run.id}/jobs?filter=all&per_page=${PAGE_SIZE}`,
  )) as { jobs: Job[]; total_count: number };
  if (total_count > PAGE_SIZE) refuse('the record does not fit one page');
  return jobs.flatMap((job) => {
    const [, name, base] = RECORD.exec(job.name) ?? [];
    const completed = Date.parse(job.completed_at ?? '');
    const fresh = now - completed <= MAX_RECORD_AGE_HOURS * MS_PER_HOUR;
    if (base === undefined || !fresh) return [];
    return LEGS.filter((leg) => leg.job === name).flatMap((leg) => {
      const conclusion = job.steps?.find((step) => step.name === leg.step)?.conclusion ?? '';
      if (!DECIDING.has(conclusion)) return [];
      return [
        { leg, run: run.id, head: run.head_sha, base, passed: conclusion === 'success', completed },
      ];
    });
  });
}

async function greenSteps(request: PlanRequest, base: string): Promise<Outcome[]> {
  const { root } = request;
  requireEligible(request);
  if (protectedChanges(changedFiles(base, 'HEAD', root)).length > 0) {
    refuse('the pull request touches the workflows or the CI scripts');
  }
  await requireOneBase(request);
  const outcomes: Outcome[] = [];
  for (const run of await earlierRuns(request)) {
    outcomes.push(...(await outcomesOf(request, run)));
  }
  const checkout = inspectCheckout(root);
  const green: Outcome[] = [];
  const decided = new Set<string>();
  for (const outcome of outcomes.sort((a, b) => b.completed - a.completed)) {
    const { leg, head, passed } = outcome;
    if (decided.has(leg.key)) continue;
    if (succeeds(['merge-base', '--is-ancestor', outcome.base, base], root) === null) continue;
    const tree = succeeds(['merge-tree', '--write-tree', outcome.base, head], root);
    const comparable = tree !== null && checkout.differing(leg.group, tree) === null;
    if (!comparable && (passed || tree !== null)) continue;
    decided.add(leg.key);
    if (passed) green.push(outcome);
  }
  return green;
}

function mergeBaseParent({ root, env }: PlanRequest): string | null {
  const { HEAD_SHA } = env;
  const [, base, head] =
    succeeds(['rev-list', '--parents', '-n', '1', 'HEAD'], root)?.split(' ') ?? [];
  return base !== undefined && head === HEAD_SHA ? base : null;
}

function planFor(base: string, reused: Record<string, string>): Omit<Plan, 'summary'> {
  const skip: Plan['skip'] = {};
  const labels: Plan['labels'] = {};
  for (const jobKey of new Set(LEGS.map((leg) => leg.jobKey))) {
    const legs = LEGS.filter((leg) => leg.jobKey === jobKey);
    const sources = [...new Set(legs.flatMap((leg) => reused[leg.key] ?? []))];
    const whole = legs.every((leg) => reused[leg.key] !== undefined);
    if (whole) skip[jobKey] = true;
    const from = `${whole ? '' : 'in part '}reused from ${sources.join(', ')}`;
    labels[jobKey] = ` [base ${base}]${sources.length > 0 ? ` ${from}` : ''}`;
  }
  return { reused, skip, labels };
}

const summaryOf = (lines: readonly string[]): string =>
  `### Browser steps\n\n${lines.map((line) => `- ${line}`).join('\n')}\n`;

export async function planReuse(request: PlanRequest): Promise<Plan> {
  const nothing = (reason: string, merged: string | null): Plan => ({
    ...(merged === null ? { reused: {}, skip: {}, labels: {} } : planFor(merged, {})),
    summary: summaryOf([`every step runs: ${reason}`]),
  });
  const { GITHUB_EVENT_NAME } = request.env;
  if (GITHUB_EVENT_NAME !== PULL_REQUEST) return nothing('this is not a pull request', null);
  const base = mergeBaseParent(request);
  if (base === null) return nothing('the checkout is not the merge of this head', null);
  try {
    const green = await greenSteps(request, base);
    const reused = Object.fromEntries(
      green.map(({ leg, head }) => [leg.key, head.slice(0, SHORT_SHA)]),
    );
    const runs = `https://github.com/${request.env.GITHUB_REPOSITORY}/actions/runs`;
    const lines = green.map(
      ({ leg, run }) => `${leg.key} reused from ${reused[leg.key]} ([run](${runs}/${run}))`,
    );
    if (lines.length === 0) return nothing('no earlier pass had the same inputs', base);
    return { ...planFor(base, reused), summary: summaryOf(lines) };
  } catch (err) {
    return nothing(err instanceof Error ? err.message : String(err), base);
  }
}

function githubReader(token: string): PlanRequest['get'] {
  return async (path) => {
    const response = await fetch(`https://api.github.com/${path}`, {
      headers: {
        accept: 'application/vnd.github+json',
        authorization: `Bearer ${token}`,
        'x-github-api-version': '2022-11-28',
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status} for ${path}`);
    return response.json();
  };
}

async function main(): Promise<void> {
  const { GITHUB_OUTPUT, GITHUB_STEP_SUMMARY, GH_TOKEN } = process.env;
  if (!GITHUB_OUTPUT) throw new Error('GITHUB_OUTPUT is not set');
  const plan = await planReuse({
    root: process.cwd(),
    env: process.env,
    now: Date.now(),
    get: githubReader(GH_TOKEN ?? ''),
  });
  const outputs = (['reused', 'skip', 'labels'] as const).map(
    (name) => `${name}=${JSON.stringify(plan[name])}\n`,
  );
  appendFileSync(GITHUB_OUTPUT, outputs.join(''));
  if (GITHUB_STEP_SUMMARY) appendFileSync(GITHUB_STEP_SUMMARY, plan.summary);
  process.stdout.write(plan.summary);
}

if (isMain(import.meta.url)) {
  try {
    await main();
  } catch (err) {
    process.stderr.write(`${LOG_PREFIX} ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  }
}
