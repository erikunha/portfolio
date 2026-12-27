import { spawn } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { AI_EVAL_PROMPT_BASELINE } from '@/scripts/ci/ai-eval-inputs';

// behavioral-test-allow: the artifact under test IS the workflow file; the trigger, the step wiring and the token scope of the job are properties of its YAML. The step scripts themselves run below under bash against a fake gh.
interface Step {
  id?: string;
  name?: string;
  if?: string;
  uses?: string;
  run?: string;
  env?: Record<string, string>;
  with?: Record<string, unknown>;
}

interface Job {
  name?: string;
  if?: string;
  needs?: string | string[];
  permissions?: Record<string, string>;
  concurrency?: { group?: string; 'cancel-in-progress'?: boolean };
  outputs?: Record<string, string>;
  steps?: Step[];
}

interface Workflow {
  on?: Record<string, { types?: string[] } | null>;
  permissions?: Record<string, string>;
  concurrency?: { group?: string; 'cancel-in-progress'?: boolean };
  jobs: Record<string, Job>;
}

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;
const LABEL = 'ai-eval';
const HASH = 'a'.repeat(64);
const OTHER_HASH = 'b'.repeat(64);
const REF = 'refs/pull/7/merge';
const HOW_TO_EVALUATE =
  'add the ai-eval label (remove it first if it is already on) to evaluate it, about US$1';
const NEVER_MESSAGE = `::notice::LLM content ${HASH} was never evaluated on this pull request; ${HOW_TO_EVALUATE}`;
const FAILED_MESSAGE = `::error::LLM content ${HASH} last failed; ${HOW_TO_EVALUATE}`;
const HEAD_SHA = 'c'.repeat(40);
const RUN_URL = 'https://github.com/o/r/actions/runs/500';
const STATUS_CONTEXT = 'AI Eval';
const STATUS_DESCRIPTION_LIMIT = 140;
const FORK_TEST = 'github.event.pull_request.head.repo.full_name';
const SAME_REPOSITORY = `${FORK_TEST} == github.repository && github.event.pull_request.base.ref == 'main'`;
const UNWRITTEN =
  "needs.status-start.outputs.written != 'true' && needs.status-result.outputs.written != 'true'";
const expression = (body: string): string => ['${{', body, '}}'].join(' ');

const text = readFileSync(join(process.cwd(), '.github', 'workflows', 'ai-eval.yml'), 'utf8');
const workflow = parse(text) as Workflow;
const job = workflow.jobs['ai-eval'];
const steps = job?.steps ?? [];
const allSteps = Object.values(workflow.jobs).flatMap((each) => each.steps ?? []);
const byId = (id: string): Step | undefined => allSteps.find((step) => step.id === id);
const scriptOf = (id: string): string => byId(id)?.run ?? '';

interface Cache {
  key: string;
  ref?: string;
  created_at?: string;
}

interface Fixture {
  pull?: unknown;
  open?: unknown[];
  caches?: Cache[];
  cachesBody?: unknown;
  failPaths?: string[];
  failKeys?: string[];
  answer?: string;
}

// A fake gh for the documented REST calls only: GET pulls/{number}, GET actions/caches (key is a
// key or a prefix, ref narrows to one ref) and POST statuses/{sha}, which it records. --jq runs
// through jq, as gh does through its built-in jq.
const FAKE_GH = `#!/usr/bin/env node
const fs = require('node:fs');
const { spawnSync } = require('node:child_process');
const args = process.argv.slice(2);
fs.appendFileSync(process.env.STUB_CALLS, args.join(' ') + '\\n');
if (args[0] !== 'api') process.exit(64);
let path = '';
let jq = '';
let method = 'GET';
const fields = {};
for (let i = 1; i < args.length; i += 1) {
  const arg = args[i];
  if (arg === '--paginate') continue;
  else if (arg === '-X') method = args[(i += 1)];
  else if (arg === '-f' || arg === '-F') {
    const [name, ...value] = args[(i += 1)].split('=');
    fields[name] = value.join('=');
  } else if (arg === '--jq') jq = args[(i += 1)];
  else path = arg;
}
const fixture = JSON.parse(fs.readFileSync(process.env.STUB_FIXTURE, 'utf8'));
const failing = (fixture.failPaths || []).some((p) => path.endsWith(p))
  || (fixture.failKeys || []).some((k) => (fields.key || '').startsWith(k));
if (failing) { process.stderr.write('HTTP 502: Bad Gateway\\n'); process.exit(1); }
if (fixture.answer !== undefined) { process.stdout.write(fixture.answer); process.exit(0); }
if (/^repos\\/[^/]+\\/[^/]+\\/statuses\\/[0-9a-f]{40}$/.test(path) && method === 'POST') {
  fs.appendFileSync(process.env.STUB_CALLS + '.posts', JSON.stringify({ path, ...fields }) + '\\n');
  process.stdout.write('{}');
  process.exit(0);
}
let body;
if (/^repos\\/[^/]+\\/[^/]+\\/pulls\\?state=open&base=main&per_page=100$/.test(path) && method === 'GET') {
  body = fixture.open || [];
} else if (/^repos\\/[^/]+\\/[^/]+\\/pulls\\/\\d+$/.test(path) && method === 'GET') {
  body = fixture.pull;
} else if (/^repos\\/[^/]+\\/[^/]+\\/actions\\/caches$/.test(path) && method === 'GET') {
  const all = (fixture.caches || []).filter(
    (c) => (!fields.key || c.key.startsWith(fields.key)) && (!fields.ref || c.ref === fields.ref),
  );
  body = fixture.cachesBody !== undefined ? fixture.cachesBody : {
    total_count: all.length,
    actions_caches: all.slice(0, Number(fields.per_page || 30)),
  };
} else {
  process.stderr.write('HTTP 404: Not Found\\n');
  process.exit(1);
}
if (!jq) { process.stdout.write(JSON.stringify(body)); process.exit(0); }
const out = spawnSync('jq', ['-r', jq], { input: JSON.stringify(body), encoding: 'utf8' });
process.stdout.write(out.stdout);
process.stderr.write(out.stderr);
process.exit(out.status === 0 ? 0 : 1);
`;

interface Result {
  status: number;
  log: string;
  outputs: Record<string, string>;
  calls: string[];
  posts?: Record<string, string>[];
}

// The fake binaries are the same for every case, so they are written once per file.
let sharedDir = '';
let sharedBin = '';
beforeAll(() => {
  sharedDir = mkdtempSync(join(tmpdir(), 'ai-eval-bin-'));
  sharedBin = join(sharedDir, 'bin');
  mkdirSync(sharedBin);
  writeFileSync(join(sharedBin, 'gh'), FAKE_GH);
  writeFileSync(join(sharedBin, 'sleep'), `#!/bin/sh\necho "sleep $*" >> "$STUB_CALLS"\n`);
  chmodSync(join(sharedBin, 'gh'), 0o755);
  chmodSync(join(sharedBin, 'sleep'), 0o755);
});
afterAll(() => {
  rmSync(sharedDir, { recursive: true, force: true });
});

interface Spawned {
  status: number | null;
  output: string;
}

function runBash(script: string, cwd: string, env: NodeJS.ProcessEnv): Promise<Spawned> {
  return new Promise((resolve) => {
    const child = spawn('bash', ['-e', '-c', script], { cwd, env });
    child.stdin.end();
    let output = '';
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => (output += chunk));
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => (output += chunk));
    child.on('error', () => resolve({ status: -1, output }));
    child.on('close', (status) => resolve({ status, output }));
  });
}

async function runStep(
  id: string,
  env: Record<string, string>,
  fixture: Fixture = {},
): Promise<Result> {
  // Every case gets its own temp dir for its output, call log and fixture, so cases can run concurrently.
  const dir = mkdtempSync(join(tmpdir(), 'ai-eval-step-'));
  const output = join(dir, 'gh_output');
  const calls = join(dir, 'calls');
  const fixtureFile = join(dir, 'fixture.json');
  try {
    writeFileSync(fixtureFile, JSON.stringify(fixture));
    writeFileSync(calls, '');
    // Functions win over PATH, so a gh or sleep earlier on a developer PATH cannot shadow the fakes.
    const fakes = `gh() { "${sharedBin}/gh" "$@"; }\nsleep() { "${sharedBin}/sleep" "$@"; }\n`;
    const result = await runBash(`${fakes}${scriptOf(id)}`, dir, {
      NODE_ENV: 'test',
      PATH: `${sharedBin}:${process.env.PATH ?? ''}`,
      GITHUB_OUTPUT: output,
      STUB_CALLS: calls,
      STUB_FIXTURE: fixtureFile,
      ...env,
    });
    const written = existsSync(output) ? readFileSync(output, 'utf8') : '';
    return {
      status: result.status ?? -1,
      log: result.output,
      outputs: Object.fromEntries(
        written
          .split('\n')
          .filter(Boolean)
          .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]),
      ),
      calls: readFileSync(calls, 'utf8').split('\n').filter(Boolean),
      posts: existsSync(`${calls}.posts`)
        ? readFileSync(`${calls}.posts`, 'utf8')
            .split('\n')
            .filter(Boolean)
            .map((line) => JSON.parse(line) as Record<string, string>)
        : [],
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('ai-eval.yml reports the AI Eval required check', () => {
  it('fires on every pull request event that changes the head, the label or the base, and on nothing else', () => {
    expect(Object.keys(workflow.on ?? {})).toEqual(['pull_request']);
    expect(workflow.on?.pull_request?.types).toEqual([
      'opened',
      'synchronize',
      'reopened',
      'labeled',
      'edited',
    ]);
  });

  it('runs one deciding job on every event, with no condition that could skip it', () => {
    expect(Object.keys(workflow.jobs)).toEqual([
      'status-start',
      'ai-eval',
      'status-result',
      'status-guard',
    ]);
    expect(job).not.toHaveProperty('if');
    expect(job).not.toHaveProperty('needs');
    expect(job).not.toHaveProperty('continue-on-error');
  });

  it('names a check run AI Eval only for a fork into main, whose token cannot post a status', () => {
    expect(job?.name).toBe(
      expression(
        `${FORK_TEST} != github.repository && github.event.pull_request.base.ref == 'main' && 'AI Eval' || 'AI Eval steps'`,
      ),
    );
    for (const id of ['status-start', 'status-result']) {
      const name = workflow.jobs[id]?.name ?? '';
      expect(name, id).toMatch(/^AI Eval status /);
      expect(name, id).not.toContain('${{');
    }
  });

  it('fails a check run named AI Eval when neither status job could write, and never passes one', {
    timeout: SUBPROCESS_TEST_TIMEOUT_MS,
  }, async () => {
    const guard = workflow.jobs['status-guard'];
    expect(guard?.needs).toEqual(['status-start', 'status-result']);
    expect(guard?.if).toBe(`always() && ${SAME_REPOSITORY} && ${UNWRITTEN}`);
    expect(guard?.name).toBe(expression(`${UNWRITTEN} && 'AI Eval' || 'AI Eval guard'`));
    expect(guard?.permissions).toEqual({});
    const result = await runStep('guard', {});
    expect(result.status).toBe(1);
    expect(result.log).toContain('AI Eval fails closed');
    expect(result.calls).toEqual([]);
    for (const [id, step] of [
      ['status-start', 'pending'],
      ['status-result', 'report'],
    ] as const) {
      expect(workflow.jobs[id]?.outputs).toEqual({
        written: expression(`steps.${step}.outputs.written`),
      });
    }
  });

  it('posts the status on same-repository pull requests only, pending first and the result last', () => {
    const start = workflow.jobs['status-start'];
    const result = workflow.jobs['status-result'];
    expect(start?.if).toBe(SAME_REPOSITORY);
    expect(start).not.toHaveProperty('needs');
    expect(result?.if).toBe(`always() && ${SAME_REPOSITORY}`);
    expect(result?.needs).toEqual(['status-start', 'ai-eval']);
    expect(job?.outputs).toEqual({ verdict: expression('steps.verdict.outputs.verdict') });
    expect(byId('report')?.env).toMatchObject({
      RESULT: expression('needs.ai-eval.result'),
      VERDICT: expression('needs.ai-eval.outputs.verdict'),
      HEAD_SHA: expression('github.event.pull_request.head.sha'),
    });
    expect(byId('pending')?.env).toMatchObject({
      HEAD_SHA: expression('github.event.pull_request.head.sha'),
    });
  });

  it('gives the deciding job read scopes only, and the status jobs the status write only', () => {
    expect(workflow.permissions).toEqual({ contents: 'read' });
    expect(job?.permissions).toEqual({
      contents: 'read',
      actions: 'read',
      'pull-requests': 'read',
    });
    for (const id of ['status-start', 'status-result']) {
      expect(workflow.jobs[id]?.permissions, id).toEqual({
        statuses: 'write',
        'pull-requests': 'read',
      });
    }
  });

  it('gives no write permission to a job that checks out, installs or runs pull request code', () => {
    const writers = Object.entries(workflow.jobs).filter(([, each]) =>
      Object.values(each.permissions ?? {}).includes('write'),
    );
    expect(writers.map(([id]) => id)).toEqual(['status-start', 'status-result']);
    for (const [id, each] of writers) {
      for (const step of each.steps ?? []) {
        expect(step, id).not.toHaveProperty('uses');
        expect(step.run, id).not.toMatch(/\b(node|pnpm|npm|npx|bash|sh|source)\b|\.\//);
        expect(JSON.stringify(step), id).not.toContain('secrets.');
      }
    }
  });

  it('queues only the deciding job, so the pending status of a new event never waits', () => {
    expect(workflow).not.toHaveProperty('concurrency');
    expect(job?.concurrency).toEqual({
      group: `ai-eval-${expression('github.event.pull_request.number')}`,
      'cancel-in-progress': false,
    });
    for (const id of ['status-start', 'status-result', 'status-guard']) {
      expect(workflow.jobs[id], id).not.toHaveProperty('concurrency');
    }
    expect(workflow.jobs['status-start']).not.toHaveProperty('needs');
  });

  it('passes every event value to a script through env, never into the script body', () => {
    for (const step of allSteps) expect(step.run ?? '', step.name).not.toContain('${{');
  });

  it('never edits a label and never re-runs another workflow', () => {
    expect(text).not.toMatch(/remove-label|add-label|\/labels|DELETE|gh pr edit|gh run rerun/);
  });

  it('pins every action to a commit SHA', () => {
    const uses = steps.flatMap((step) => (step.uses ? [step.uses] : []));
    expect(uses.length).toBeGreaterThan(0);
    for (const ref of uses) {
      expect(ref.startsWith('./') || /@[0-9a-f]{40}$/.test(ref), ref).toBe(true);
    }
  });
});

describe('ai-eval.yml step wiring', () => {
  const ifOf = (step: Step | undefined): string | undefined => step?.if;
  const checkout = steps.find((step) => step.uses?.startsWith('actions/checkout@'));
  const setupNode = steps.find((step) => step.uses?.startsWith('actions/setup-node@'));
  const setup = steps.find((step) => step.uses === './.github/actions/setup');
  const saves = steps.filter((step) => step.uses?.startsWith('actions/cache/save@'));
  const startedWrite = steps.find((step) => step.run?.includes('> .ai-eval-ran'));
  const passWrite = steps.find((step) => step.run?.includes('> .ai-eval-pass'));
  const startedSave = saves.find((step) => String(step.with?.path) === '.ai-eval-ran');
  const passSave = saves.find((step) => String(step.with?.path) === '.ai-eval-pass');
  const token = `${expression('steps.hash.outputs.hash')}-${expression('github.run_id')}-${expression('github.run_attempt')}`;

  it('chains every step on the answer of the guard before it', () => {
    expect(ifOf(byId('source'))).toBeUndefined();
    expect(ifOf(byId('pr'))).toBe("steps.source.outputs.continue == 'true'");
    for (const step of [checkout, setupNode, byId('changes'), byId('llm')]) {
      expect(ifOf(step)).toBe("steps.pr.outputs.continue == 'true'");
    }
    for (const step of [byId('hash'), byId('base')]) {
      expect(ifOf(step)).toBe("steps.llm.outputs.continue == 'true'");
    }
    expect(ifOf(byId('decide'))).toBe("steps.base.outputs.continue == 'true'");
    for (const step of [startedWrite, startedSave, byId('started'), setup, byId('eval')]) {
      expect(ifOf(step)).toBe("steps.decide.outputs.run == 'true'");
    }
    for (const step of [passWrite, passSave]) {
      expect(ifOf(step)).toBe("steps.eval.outcome == 'success'");
    }
    expect(ifOf(byId('verdict'))).toBe('always()');
  });

  it('confirms the started marker before paying, and pays before saving the pass marker', () => {
    const order = [
      byId('decide'),
      startedWrite,
      startedSave,
      byId('started'),
      setup,
      byId('eval'),
      passWrite,
      passSave,
      byId('verdict'),
    ].map((step) => steps.indexOf(step as Step));
    expect(order.every((position) => position >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(steps.at(-1)).toBe(byId('verdict'));
  });

  it('hashes and evaluates the head commit, not the merge commit, with the full history', () => {
    expect(checkout?.with).toMatchObject({
      ref: expression('github.event.pull_request.head.sha'),
      'fetch-depth': 0,
      'persist-credentials': false,
    });
    expect(steps.filter((step) => step.uses?.startsWith('actions/checkout@'))).toHaveLength(1);
  });

  it('asks detect-changes about the diff against the base, and hashes with the script over the same paths', () => {
    expect(byId('changes')?.run).toBe('node scripts/ci/detect-changes.ts');
    expect(byId('changes')?.env).toEqual({
      EVENT_NAME: expression('github.event_name'),
      BASE_SHA: expression('github.event.pull_request.base.sha'),
      HEAD_SHA: expression('github.event.pull_request.head.sha'),
    });
    expect(byId('llm')?.env?.AI_CHANGED).toBe(expression('steps.changes.outputs.ai'));
    expect(byId('hash')?.run).toBe('node scripts/ci/ai-eval-hash.ts');
    expect(text).not.toContain('hashFiles(');
    expect(text).not.toContain('features/ask/');
  });

  it('saves one started and one pass marker per run attempt, under the hash the decision used', () => {
    expect(saves).toHaveLength(2);
    expect(startedSave?.with?.key).toBe(`ai-eval-ran-${token}`);
    expect(passSave?.with?.key).toBe(`ai-eval-pass-${token}`);
    expect(byId('started')?.env?.STARTED_KEY).toBe(`ai-eval-ran-${token}`);
    expect(byId('decide')?.env?.CONTENT_HASH).toBe(expression('steps.hash.outputs.hash'));
    expect(text).not.toContain('actions/cache/restore');
    expect(text).not.toMatch(/actions\/cache@/);
  });

  it('reads the open state through the API and the event action and added label from the event', () => {
    expect(scriptOf('pr')).not.toContain('labels');
    expect(JSON.stringify(job)).not.toContain('pull_request.labels');
    expect(text).not.toContain('github.event.pull_request.state');
    expect(text).not.toContain('github.event.pull_request.merged');
    expect(byId('decide')?.env).toMatchObject({
      ACTION: expression('github.event.action'),
      ADDED_LABEL: expression('github.event.label.name'),
      DEPENDABOT: expression('steps.source.outputs.dependabot'),
      REF: expression('github.ref'),
    });
  });

  it('runs the eval with the gateway secret, and gives no earlier step a secret', () => {
    const paid = byId('eval');
    expect(paid?.run).toBe('pnpm ask:eval');
    expect(paid?.env).toEqual({
      AI_GATEWAY_API_KEY: expression('secrets.AI_GATEWAY_API_KEY_BUILD'),
    });
    expect(text).not.toContain('GITHUB_ENV');
    expect(paid).not.toHaveProperty('continue-on-error');
    const before = steps.slice(0, steps.indexOf(paid as Step));
    expect(JSON.stringify(before)).not.toContain('secrets.');
  });

  it('feeds the verdict from every guard and the eval outcome', () => {
    expect(byId('verdict')?.env).toEqual({
      SOURCE: expression('steps.source.outputs.continue'),
      LIVE: expression('steps.pr.outputs.continue'),
      LLM: expression('steps.llm.outputs.continue'),
      CONTENT: expression('steps.base.outputs.continue'),
      RUN: expression('steps.decide.outputs.run'),
      EVAL: expression('steps.eval.outcome'),
    });
  });
});

describe.concurrent('ai-eval.yml skip paths', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  const same = { HEAD_REPO: 'o/r', BASE_REPO: 'o/r', ACTOR: 'owner' };

  it('continues for a same-repository pull request a person opened', async () => {
    const result = await runStep('source', same);
    expect(result.status).toBe(0);
    expect(result.outputs.continue).toBe('true');
  });

  it('continues for a Dependabot pull request when a person triggered the event, whose run can read the secret', async () => {
    const result = await runStep('source', same);
    expect(byId('source')?.env).toEqual({
      HEAD_REPO: expression('github.event.pull_request.head.repo.full_name'),
      BASE_REPO: expression('github.repository'),
      ACTOR: expression('github.actor'),
    });
    expect(result.outputs).toEqual({ continue: 'true', dependabot: 'false' });
  });

  it('goes on to the marker decision, marked, when Dependabot triggered the event', async () => {
    const result = await runStep('source', { ...same, ACTOR: 'dependabot[bot]' });
    expect(result.status).toBe(0);
    expect(result.outputs).toEqual({ continue: 'true', dependabot: 'true' });
    expect(result.log).toMatch(/never pay/);
  });

  it('detects Dependabot by the actor only, never by the pull request author or a look-alike', async () => {
    expect(text).not.toMatch(/pull_request\.user|github\.event\.sender|github\.triggering_actor/);
    const actors = ['dependabot', 'dependabot[bot]x', 'Dependabot[bot]', 'owner'];
    const results = await Promise.all(
      actors.map((actor) => runStep('source', { ...same, ACTOR: actor })),
    );
    for (const [index, result] of results.entries()) {
      expect(result.outputs.dependabot, actors[index]).toBe('false');
    }
  });

  it.each([
    ['a fork', { HEAD_REPO: 'fork/r' }, /fork \(fork\/r\)/],
    ['a deleted fork', { HEAD_REPO: '' }, /fork \(deleted\)/],
  ])('skips %s with success and a logged reason', async (_name, change, reason) => {
    const result = await runStep('source', { ...same, ...change });
    expect(result.status).toBe(0);
    expect(result.outputs.continue).toBe('false');
    expect(result.log).toMatch(/AI Eval skipped/);
    expect(result.log).toMatch(reason);
  });

  const prEnv = { GH_TOKEN: 't', REPO: 'o/r', PR_NUMBER: '7' };
  const pull = (state: string, merged: boolean, labels: string[]) => ({
    pull: { state, merged, labels: labels.map((name) => ({ name })) },
  });

  it.each([[[]], [['bug']], [['bug', LABEL]]])(
    'reads the pull request live and continues when it is open, whatever its labels (%j)',
    async (labels) => {
      const result = await runStep('pr', prEnv, pull('open', false, labels));
      expect(result.status).toBe(0);
      expect(result.outputs.continue).toBe('true');
      expect(result.calls).toEqual([expect.stringMatching(/^api repos\/o\/r\/pulls\/7 --jq /)]);
    },
  );

  it.each([false, true])(
    'skips a closed pull request (merged %s) with success and a logged reason',
    async (merged) => {
      const result = await runStep('pr', prEnv, pull('closed', merged, [LABEL]));
      expect(result.status).toBe(0);
      expect(result.outputs.continue).toBe('false');
      expect(result.log).toMatch(/AI Eval skipped: pull request #7 is closed/);
    },
  );

  it('continues when the diff touches the LLM path and skips with a reason when it does not', async () => {
    expect((await runStep('llm', { AI_CHANGED: 'true' })).outputs.continue).toBe('true');
    const skipped = await runStep('llm', { AI_CHANGED: 'false' });
    expect(skipped.status).toBe(0);
    expect(skipped.outputs.continue).toBe('false');
    expect(skipped.log).toContain('does not touch the LLM path');
  });
});

describe.concurrent('ai-eval.yml fails closed on every read', {
  timeout: SUBPROCESS_TEST_TIMEOUT_MS,
}, () => {
  const prEnv = { GH_TOKEN: 't', REPO: 'o/r', PR_NUMBER: '7' };

  it.each([
    ['the API call fails', { failPaths: ['/pulls/7'] }],
    ['the state is missing', { pull: { merged: false } }],
    ['the state is unknown', { pull: { state: 'draft', merged: false } }],
    ['merged is missing', { pull: { state: 'open' } }],
    ['an open pull request is merged', { pull: { state: 'open', merged: true } }],
    ['the body is not an object', { pull: 'oops' }],
    ['the answer has no merged field', { answer: 'open\n' }],
    ['the merged answer is unknown', { answer: 'open maybe\n' }],
    ['the answer has an extra field', { answer: 'open false extra\n' }],
    ['the answer is empty', { answer: '' }],
  ])('fails the pull request read when %s', async (_name, fixture) => {
    const result = await runStep('pr', prEnv, fixture as Fixture);
    expect(result.status).not.toBe(0);
    expect(result.outputs.continue).toBeUndefined();
    expect(result.log).toContain('AI Eval fails closed');
  });

  it.each(['', 'maybe'])('fails when detect-changes gave no ai answer (%j)', async (answer) => {
    const result = await runStep('llm', { AI_CHANGED: answer });
    expect(result.status).toBe(1);
    expect(result.outputs.continue).toBeUndefined();
  });
});

describe.concurrent('ai-eval.yml decision on the markers', {
  timeout: SUBPROCESS_TEST_TIMEOUT_MS,
}, () => {
  const env = (action: string, label = '') => ({
    GH_TOKEN: 't',
    REPO: 'o/r',
    REF,
    ACTION: action,
    ADDED_LABEL: label,
    DEPENDABOT: 'false',
    CONTENT_HASH: HASH,
  });
  const ran = (run: string, at: string, hash = HASH, ref = REF): Cache => ({
    key: `ai-eval-ran-${hash}-${run}-1`,
    ref,
    created_at: at,
  });
  const pass = (run: string, at: string, hash = HASH, ref = REF): Cache => ({
    key: `ai-eval-pass-${hash}-${run}-1`,
    ref,
    created_at: at,
  });
  const T1 = '2026-12-01T10:00:00Z';
  const T2 = '2026-12-02T10:00:00Z';
  const T3 = '2026-12-03T10:00:00Z';
  const NON_LABEL_EVENTS: [string, string][] = [
    ['opened', ''],
    ['synchronize', ''],
    ['synchronize', LABEL],
    ['reopened', ''],
    ['edited', ''],
    ['labeled', 'bug'],
    ['labeled', 'ai-eval-extra'],
  ];
  const ALL_EVENTS: [string, string][] = [...NON_LABEL_EVENTS, ['labeled', LABEL]];

  it('runs when the ai-eval label is added and the content has no run yet', async () => {
    const result = await runStep('decide', env('labeled', LABEL), { caches: [] });
    expect(result.status).toBe(0);
    expect(result.outputs.run).toBe('true');
  });

  it('does not pay when a pull request opens, and pays on the label event that follows, once', async () => {
    const opened = await runStep('decide', env('opened', ''), { caches: [] });
    const labeled = await runStep('decide', env('labeled', LABEL), { caches: [] });
    const again = await runStep('decide', env('labeled', LABEL), {
      caches: [ran('100', T1), pass('100', T2)],
    });
    expect([opened.outputs.run, labeled.outputs.run, again.outputs.run]).toEqual([
      'waiting',
      'true',
      'false',
    ]);
    expect([opened.status, labeled.status, again.status]).toEqual([0, 0, 0]);
    expect(again.log).toContain('passed');
  });

  it('runs when the ai-eval label is added after a failure, so a re-label reruns', async () => {
    const result = await runStep('decide', env('labeled', LABEL), { caches: [ran('100', T1)] });
    expect(result.outputs.run).toBe('true');
  });

  it.each(NON_LABEL_EVENTS)(
    'waits on %s (label %j) without paying or failing when the hash has no run yet',
    async (action, label) => {
      const result = await runStep('decide', env(action, label), {
        caches: [
          ran('90', T1, OTHER_HASH),
          pass('90', T1, OTHER_HASH),
          ran('91', T1, HASH, 'refs/pull/8/merge'),
        ],
      });
      expect(result.status).toBe(0);
      expect(result.outputs.run).toBe('waiting');
      expect(result.log).toContain(NEVER_MESSAGE);
    },
  );

  it.each(ALL_EVENTS)(
    'skips %s (label %j) with success when the last run passed',
    async (action, label) => {
      const result = await runStep('decide', env(action, label), {
        caches: [ran('100', T1), pass('100', T2)],
      });
      expect(result.status).toBe(0);
      expect(result.outputs.run).toBe('false');
      expect(result.log).toMatch(
        /AI Eval skipped: the last eval of LLM content a+ \(run 100-1\) passed/,
      );
    },
  );

  it.each(NON_LABEL_EVENTS)(
    'fails %s (label %j) without paying when the last run failed',
    async (action, label) => {
      const result = await runStep('decide', env(action, label), { caches: [ran('100', T1)] });
      expect(result.status).toBe(1);
      expect(result.outputs.run).toBe('failed-before');
      expect(result.log).toContain(FAILED_MESSAGE);
    },
  );

  it('keeps the check red when a re-label run failed after an earlier pass of the same hash', async () => {
    const result = await runStep('decide', env('synchronize'), {
      caches: [ran('100', T1), pass('100', T1), ran('200', T3)],
    });
    expect(result.status).toBe(1);
    expect(result.log).toContain(FAILED_MESSAGE);
  });

  it('passes when the newest run of the hash passed after an earlier failure', async () => {
    const result = await runStep('decide', env('synchronize'), {
      caches: [ran('300', T3), ran('100', T1), pass('300', T3)],
    });
    expect(result.outputs.run).toBe('false');
  });

  it('picks the last run by creation time, so a re-run attempt of an older run counts as the newest', async () => {
    const result = await runStep('decide', env('synchronize'), {
      caches: [
        ran('200', T2),
        pass('200', T2),
        { ...ran('100', T3), key: `ai-eval-ran-${HASH}-100-2` },
      ],
    });
    expect(result.status).toBe(1);
    expect(result.log).toContain(FAILED_MESSAGE);
  });

  it('does not take a pass of another run of the same hash as the pass of the last run', async () => {
    const result = await runStep('decide', env('synchronize'), {
      caches: [ran('200', T2), pass('100', T1)],
    });
    expect(result.status).toBe(1);
  });

  it.each([
    ['the marker listing fails', { failKeys: ['ai-eval-ran-'] }],
    ['the pass lookup fails', { caches: [ran('100', T1)], failKeys: ['ai-eval-pass-'] }],
    ['the listing has no cache array', { cachesBody: { total_count: 0 } }],
    ['the listing has no count', { cachesBody: { actions_caches: [] } }],
    [
      'the listing is longer than one page',
      { cachesBody: { total_count: 101, actions_caches: [ran('1', T1)] } },
    ],
    [
      'a marker key has an unexpected shape',
      { caches: [{ key: `ai-eval-ran-${HASH}-x`, ref: REF, created_at: T1 }] },
    ],
  ])('fails closed when %s', async (_name, fixture) => {
    const result = await runStep('decide', env('synchronize'), fixture as Fixture);
    expect(result.status).toBe(1);
    expect(result.outputs.run).toBeUndefined();
    expect(result.log).toContain('AI Eval fails closed');
  });

  it.each([
    ['an empty hash', { CONTENT_HASH: '' }],
    ['a short hash', { CONTENT_HASH: 'abc' }],
    ['a non-pull-request ref', { REF: 'refs/heads/main' }],
  ])('fails closed on %s, before any read or a forced run', async (_name, change) => {
    const result = await runStep('decide', { ...env('labeled', LABEL), ...change });
    expect(result.status).toBe(1);
    expect(result.outputs.run).toBeUndefined();
    expect(result.calls).toEqual([]);
  });

  it('lists only this pull request ref, by the ran prefix of this hash, on one full page', async () => {
    const result = await runStep('decide', env('synchronize'), { caches: [] });
    expect(result.calls).toEqual([
      expect.stringContaining(
        `api -X GET repos/o/r/actions/caches -f key=ai-eval-ran-${HASH}- -f ref=${REF} -F per_page=100 --jq`,
      ),
    ]);
  });
});

describe.concurrent('ai-eval.yml decision on a Dependabot-triggered event', {
  timeout: SUBPROCESS_TEST_TIMEOUT_MS,
}, () => {
  const env = (action: string, label = '') => ({
    GH_TOKEN: 't',
    REPO: 'o/r',
    REF,
    ACTION: action,
    ADDED_LABEL: label,
    DEPENDABOT: 'true',
    CONTENT_HASH: HASH,
  });
  const ran = (run: string, at: string): Cache => ({
    key: `ai-eval-ran-${HASH}-${run}-1`,
    ref: REF,
    created_at: at,
  });
  const pass = (run: string, at: string): Cache => ({
    key: `ai-eval-pass-${HASH}-${run}-1`,
    ref: REF,
    created_at: at,
  });
  const T1 = '2026-12-01T10:00:00Z';
  const T2 = '2026-12-02T10:00:00Z';
  const EVENTS: [string, string][] = [
    ['opened', ''],
    ['synchronize', ''],
    ['reopened', ''],
    ['edited', ''],
    ['labeled', 'bug'],
    ['labeled', LABEL],
  ];

  it.each(EVENTS)(
    'fails %s (label %j) when the last eval of the hash failed, so a rebase cannot turn it green',
    async (action, label) => {
      const result = await runStep('decide', env(action, label), { caches: [ran('100', T1)] });
      expect(result.status).toBe(1);
      expect(result.outputs.run).toBe('failed-before');
      expect(result.log).toContain(FAILED_MESSAGE);
    },
  );

  it('fails when the newest run of the hash failed after an older pass', async () => {
    const result = await runStep('decide', env('synchronize'), {
      caches: [ran('100', T1), pass('100', T1), ran('200', T2)],
    });
    expect(result.status).toBe(1);
    expect(result.log).toContain(FAILED_MESSAGE);
  });

  it.each(EVENTS)(
    'skips %s (label %j) with success when the last eval passed',
    async (action, label) => {
      const result = await runStep('decide', env(action, label), {
        caches: [ran('100', T1), pass('100', T2)],
      });
      expect(result.status).toBe(0);
      expect(result.outputs.run).toBe('false');
      expect(result.log).toMatch(
        /AI Eval skipped: the last eval of LLM content a+ \(run 100-1\) passed/,
      );
    },
  );

  it.each(EVENTS)(
    'fails %s (label %j) without paying when the hash has no run',
    async (action, label) => {
      const result = await runStep('decide', env(action, label), { caches: [] });
      expect(result.status).toBe(0);
      expect(result.outputs.run).toBe('waiting');
      expect(result.log).toContain(NEVER_MESSAGE);
    },
  );

  it('reads the markers even for the ai-eval label, and never forces a run', async () => {
    const result = await runStep('decide', env('labeled', LABEL), {
      caches: [ran('100', T1), pass('100', T2)],
    });
    expect(result.outputs.run).toBe('false');
    expect(result.calls.length).toBeGreaterThan(0);
  });

  it.each([
    ['the marker listing fails', { failKeys: ['ai-eval-ran-'] }],
    ['the pass lookup fails', { caches: [ran('100', T1)], failKeys: ['ai-eval-pass-'] }],
    ['the token cannot list the caches', { failPaths: ['/actions/caches'] }],
    ['the listing has no cache array', { cachesBody: { total_count: 0 } }],
    [
      'the listing is longer than one page',
      { cachesBody: { total_count: 101, actions_caches: [ran('1', T1)] } },
    ],
  ])('fails closed when %s', async (_name, fixture) => {
    const result = await runStep('decide', env('synchronize'), fixture as Fixture);
    expect(result.status).toBe(1);
    expect(result.outputs.run).toBeUndefined();
    expect(result.log).toContain('AI Eval fails closed');
  });

  it.each(['', 'maybe', 'True'])(
    'fails closed on an unknown Dependabot answer (%j)',
    async (answer) => {
      const result = await runStep(
        'decide',
        { ...env('synchronize'), DEPENDABOT: answer },
        { caches: [] },
      );
      expect(result.status).toBe(1);
      expect(result.outputs.run).toBeUndefined();
      expect(result.log).toContain('the Dependabot answer');
    },
  );

  it('never answers run=true, whatever the markers say', async () => {
    const cases = [[], [ran('1', T1)], [ran('1', T1), pass('1', T2)]].flatMap((caches) =>
      EVENTS.map(([action, label]) => ({ caches, action, label })),
    );
    const results = await Promise.all(
      cases.map(({ caches, action, label }) => runStep('decide', env(action, label), { caches })),
    );
    for (const [index, result] of results.entries()) {
      expect(result.outputs.run, `${cases[index]?.action} ${cases[index]?.label}`).not.toBe('true');
    }
  });
});

describe.concurrent('ai-eval.yml compares the LLM content with the merge base', {
  timeout: SUBPROCESS_TEST_TIMEOUT_MS,
}, () => {
  const PROMPT = 'features/ask/server/prompt.ts';
  const PROMPT_TEST = 'features/ask/server/prompt.test.ts';
  const RUNNER = 'evals/ask/runner.ts';
  const RUNNER_SOURCE = "import '@/features/ask/server/prompt';";
  const hashScript = join(process.cwd(), 'scripts', 'ci', 'ai-eval-hash.ts');

  async function compare(
    change: Record<string, string>,
    broken: Record<string, string> = {},
    { runnerAtFork = true } = {},
  ): Promise<Result> {
    const dir = mkdtempSync(join(tmpdir(), 'ai-eval-base-'));
    const repo = join(dir, 'repo');
    const temp = join(dir, 'temp');
    const output = join(dir, 'gh_output');
    const env = {
      NODE_ENV: 'test' as const,
      PATH: process.env.PATH,
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_CONFIG_NOSYSTEM: '1',
    };
    const inRepo = async (script: string): Promise<string> => {
      const result = await runBash(script, repo, env);
      expect(result.status, result.output).toBe(0);
      return result.output.trim();
    };
    const commit =
      'git add . && git -c user.name=t -c user.email=t@example.com commit -qm "$RANDOM" && git rev-parse HEAD';
    try {
      mkdirSync(join(repo, 'features/ask/server'), { recursive: true });
      mkdirSync(temp);
      writeFileSync(join(repo, PROMPT), 'base prompt');
      writeFileSync(join(repo, PROMPT_TEST), 'base test');
      mkdirSync(join(repo, 'evals/ask'), { recursive: true });
      mkdirSync(join(repo, dirname(AI_EVAL_PROMPT_BASELINE)), { recursive: true });
      writeFileSync(join(repo, AI_EVAL_PROMPT_BASELINE), 'base baseline');
      if (runnerAtFork) writeFileSync(join(repo, RUNNER), RUNNER_SOURCE);
      const fork = await inRepo(`git init -q -b main && ${commit}`);
      await inRepo('git checkout -q -b topic');
      for (const [file, body] of Object.entries(change)) writeFileSync(join(repo, file), body);
      const head = await inRepo(commit);
      const hashed = await inRepo(`node "${hashScript}"`);
      await inRepo('git checkout -q main');
      writeFileSync(join(repo, PROMPT), 'main moved on');
      const base = await inRepo(commit);
      await inRepo('git checkout -q topic');
      expect(fork).toMatch(/^[0-9a-f]{40}$/);
      const result = await runBash(scriptOf('base'), repo, {
        ...env,
        GITHUB_OUTPUT: output,
        GITHUB_WORKSPACE: process.cwd(),
        RUNNER_TEMP: temp,
        BASE_SHA: base,
        HEAD_SHA: head,
        CONTENT_HASH: hashed.slice(-HASH.length),
        ...broken,
      });
      const written = existsSync(output) ? readFileSync(output, 'utf8').trim() : '';
      return {
        status: result.status ?? -1,
        log: result.output,
        outputs: written ? { continue: written.replace('continue=', '') } : {},
        calls: [],
      };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  it('passes a test-only edit without an eval, also after the base branch moved', async () => {
    const result = await compare({ [PROMPT_TEST]: 'new test' });
    expect(result.status, result.log).toBe(0);
    expect(result.outputs.continue).toBe('false');
    expect(result.log).toMatch(/AI Eval skipped: LLM content [0-9a-f]{64} is the same/);
  });

  it('goes on to the markers when the prompt changed', async () => {
    const result = await compare({ [PROMPT]: 'new prompt' });
    expect(result.status, result.log).toBe(0);
    expect(result.outputs.continue).toBe('true');
  });

  it('goes on to the markers when the merge base has no runner yet', async () => {
    const result = await compare({ [RUNNER]: RUNNER_SOURCE }, {}, { runnerAtFork: false });
    expect(result.status, result.log).toBe(0);
    expect(result.outputs.continue).toBe('true');
  });

  it.each([
    ['the merge base is unknown', { BASE_SHA: '0'.repeat(40) }],
    ['the hash script does not run', { GITHUB_WORKSPACE: '/nonexistent' }],
  ])('fails closed when %s', async (_name, broken) => {
    const result = await compare({ [PROMPT_TEST]: 'new test' }, broken);
    expect(result.status).toBe(1);
    expect(result.outputs.continue).toBeUndefined();
    expect(result.log).toContain('AI Eval fails closed');
  });
});

describe.concurrent('ai-eval.yml confirms the started marker before paying', {
  timeout: SUBPROCESS_TEST_TIMEOUT_MS,
}, () => {
  const KEY = `ai-eval-ran-${HASH}-500-1`;
  const env = { GH_TOKEN: 't', REPO: 'o/r', REF, STARTED_KEY: KEY };

  it('goes on when the marker is visible', async () => {
    const result = await runStep('started', env, { caches: [{ key: KEY, ref: REF }] });
    expect(result.status).toBe(0);
    expect(result.calls.filter((call) => call.startsWith('sleep'))).toEqual([]);
  });

  it('fails before the eval when the marker never shows up, after retrying', async () => {
    const result = await runStep('started', env, { caches: [{ key: `${KEY}0`, ref: REF }] });
    expect(result.status).toBe(1);
    expect(result.log).toContain('fails closed before paying');
    expect(result.calls.filter((call) => call.startsWith('api'))).toHaveLength(5);
  });

  it('fails when the marker read fails', async () => {
    const result = await runStep('started', env, { failKeys: ['ai-eval-ran-'] });
    expect(result.status).toBe(1);
    expect(result.log).toContain('AI Eval fails closed');
  });
});

describe.concurrent('ai-eval.yml verdict', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  const all = {
    SOURCE: 'true',
    LIVE: 'true',
    LLM: 'true',
    CONTENT: 'true',
    RUN: 'true',
    EVAL: 'success',
  };

  it.each([
    ['a fork skip', { SOURCE: 'false', LIVE: '', LLM: '', RUN: '', EVAL: '' }, undefined],
    ['a closed pull request skip', { LIVE: 'false', LLM: '', RUN: '', EVAL: '' }, 'closed'],
    ['a diff off the LLM path', { LLM: 'false', CONTENT: '', RUN: '', EVAL: '' }, 'untouched'],
    ['LLM content equal to the merge base', { CONTENT: 'false', RUN: '', EVAL: '' }, 'unchanged'],
    ['a last run that passed', { RUN: 'false', EVAL: 'skipped' }, 'passed-before'],
    ['an eval that passed', {}, 'passed'],
    ['content waiting for its label', { RUN: 'waiting', EVAL: 'skipped' }, 'waiting'],
  ])('ends without a failure for %s and names the verdict', async (_name, change, verdict) => {
    const result = await runStep('verdict', { ...all, ...change });
    expect(result.status).toBe(0);
    expect(result.outputs.verdict).toBe(verdict);
  });

  it.each([
    ['an eval that failed', { EVAL: 'failure' }, 'eval-failed'],
    ['an eval that was cancelled', { EVAL: 'cancelled' }, 'eval-failed'],
    ['an eval that never ran', { EVAL: 'skipped' }, 'eval-failed'],
    ['content whose last eval failed', { RUN: 'failed-before', EVAL: 'skipped' }, 'failed-before'],
  ])('reports failure for %s and names the verdict', async (_name, change, verdict) => {
    const result = await runStep('verdict', { ...all, ...change });
    expect(result.status).toBe(1);
    expect(result.outputs.verdict).toBe(verdict);
  });

  it.each([
    ['a decision that failed', { RUN: '', EVAL: '' }],
    ['a source step that gave no answer', { SOURCE: '' }],
    ['a pull request read that failed', { LIVE: '' }],
    ['a change detection that failed', { LLM: '' }],
    ['a merge base comparison that failed', { CONTENT: '', RUN: '', EVAL: '' }],
    ['a guard with an unknown answer', { LIVE: 'yes' }],
  ])('fails closed with no verdict for %s', async (_name, change) => {
    const result = await runStep('verdict', { ...all, ...change });
    expect(result.status).toBe(1);
    expect(result.outputs.verdict).toBeUndefined();
    expect(result.log).toContain('AI Eval fails closed');
  });
});

const statusEnv = { GH_TOKEN: 't', REPO: 'o/r', PR_NUMBER: '7', HEAD_SHA, RUN_URL };
const PASSING_VERDICTS = ['passed', 'passed-before', 'untouched', 'unchanged'];
const ALL_VERDICTS = [
  ...PASSING_VERDICTS,
  'closed',
  'waiting',
  'failed-before',
  'eval-failed',
  '',
  'success',
  'bogus',
];
const JOB_RESULTS = ['success', 'failure', 'cancelled', 'skipped', ''];
const ANOTHER =
  'Waiting: another open pull request to main has this commit. Close it, then re-run all jobs';

const livePull = (state = 'open', base = 'main', sha = HEAD_SHA) => ({
  state,
  base: { ref: base },
  head: { sha },
});
const openPull = (number: number, sha = HEAD_SHA, repo = 'o/r') => ({
  number,
  head: { sha, repo: { full_name: repo } },
});
const live: Fixture = { pull: livePull(), open: [openPull(7)] };

const report = async (
  RESULT: string,
  VERDICT: string,
  fixture: Fixture = live,
): Promise<Record<string, string>> => {
  const result = await runStep('report', { ...statusEnv, RESULT, VERDICT }, fixture);
  expect(result.status, result.log).toBe(0);
  expect(result.outputs.written).toBe('true');
  expect(result.posts).toHaveLength(1);
  return result.posts?.[0] ?? {};
};

const bothJobs = ['pending', 'report'] as const;
const passing = { ...statusEnv, RESULT: 'success', VERDICT: 'passed' };

describe.concurrent('ai-eval.yml posts the AI Eval commit status', {
  timeout: SUBPROCESS_TEST_TIMEOUT_MS,
}, () => {
  it('marks the head commit pending before anything is decided', async () => {
    const result = await runStep('pending', statusEnv, live);
    expect(result.status, result.log).toBe(0);
    expect(result.outputs.written).toBe('true');
    expect(result.posts).toEqual([
      {
        path: `repos/o/r/statuses/${HEAD_SHA}`,
        state: 'pending',
        context: STATUS_CONTEXT,
        description: 'Checking this commit',
        target_url: RUN_URL,
      },
    ]);
  });

  it('says on the pull request how to run a waiting eval, as pending', async () => {
    expect(await report('success', 'waiting')).toEqual({
      path: `repos/o/r/statuses/${HEAD_SHA}`,
      state: 'pending',
      context: STATUS_CONTEXT,
      description: 'Waiting: add the ai-eval label (remove it first if on) to run it, about US$1',
      target_url: RUN_URL,
    });
  });

  it('says a run is coming when the pull request opened with the label on, still pending', async () => {
    expect(byId('report')?.env?.LABELLED_AT_OPEN).toBe(
      expression(
        "github.event.action == 'opened' && contains(github.event.pull_request.labels.*.name, 'ai-eval')",
      ),
    );
    const posted = await Promise.all(
      ['true', 'false'].map((LABELLED_AT_OPEN) =>
        runStep('report', { ...passing, VERDICT: 'waiting', LABELLED_AT_OPEN }, live),
      ),
    );
    expect(
      posted.map((result) => [result.posts?.[0]?.state, result.posts?.[0]?.description]),
    ).toEqual([
      ['pending', 'Running: the ai-eval label was on at opening, so its paid run follows'],
      ['pending', 'Waiting: add the ai-eval label (remove it first if on) to run it, about US$1'],
    ]);
  });

  it('posts success only for a job that succeeded with a passing verdict', async () => {
    const cases = JOB_RESULTS.flatMap((result) =>
      ALL_VERDICTS.map((verdict) => ({ result, verdict })),
    );
    const posted = await Promise.all(cases.map(({ result, verdict }) => report(result, verdict)));
    for (const [index, post] of posted.entries()) {
      const { result, verdict } = cases[index] ?? { result: '', verdict: '' };
      const passes = result === 'success' && PASSING_VERDICTS.includes(verdict);
      expect(post.state === 'success', `${result} ${verdict} ${post.state}`).toBe(passes);
      expect(post.context).toBe(STATUS_CONTEXT);
      expect((post.description ?? '').length).toBeGreaterThan(0);
      expect((post.description ?? '').length).toBeLessThanOrEqual(STATUS_DESCRIPTION_LIMIT);
    }
  });

  it.each([
    ['failure', 'eval-failed', /did not pass/],
    ['failure', 'failed-before', /last eval .* did not pass.*ai-eval.*US\$1/],
    ['failure', '', /step broke/],
    ['failure', 'waiting', /step broke/],
    ['skipped', '', /step broke/],
    ['success', 'bogus', /no verdict/],
    ['success', '', /no verdict/],
  ])('posts a failure for a %s job with verdict %j', async (result, verdict, text) => {
    const post = await report(result, verdict);
    expect(post.state).toBe('failure');
    expect(post.description).toMatch(text);
  });

  it.each(ALL_VERDICTS)('leaves a cancelled run pending, never green (%j)', async (verdict) => {
    const post = await report('cancelled', verdict);
    expect(post.state).toBe('pending');
    expect(post.description).toMatch(/Cancelled/);
  });

  const elsewhere: [string, Fixture][] = [
    ['closed', { pull: livePull('closed') }],
    ['into another base', { pull: livePull('open', 'release') }],
    ['on another head by now', { pull: livePull('open', 'main', 'd'.repeat(40)) }],
  ];

  it.each(
    bothJobs.flatMap((id) => elsewhere.map(([name, fixture]) => [id, name, fixture] as const)),
  )('posts nothing from %s for a pull request %s', async (id, _name, fixture) => {
    const result = await runStep(id, passing, fixture);
    expect(result.status, result.log).toBe(0);
    expect(result.posts).toEqual([]);
    expect(result.outputs.written).toBe('true');
  });

  const unreadable: [string, Fixture][] = [
    ['the read fails', { failPaths: ['/pulls/7'] }],
    ['the state is unknown', { pull: livePull('draft') }],
    ['the head is missing', { pull: { state: 'open', base: { ref: 'main' } } }],
  ];

  it.each(unreadable)('posts pending before the decision when %s', async (_name, fixture) => {
    const result = await runStep('pending', statusEnv, fixture);
    expect(result.status, result.log).toBe(0);
    expect(result.posts?.map((post) => post.state)).toEqual(['pending']);
  });

  it.each(unreadable)('ends red and pending, never green, when %s', async (_name, fixture) => {
    const result = await runStep('report', passing, fixture);
    expect(result.status).toBe(1);
    expect(result.posts?.map((post) => post.state)).toEqual(['pending']);
    expect(result.log).toContain('AI Eval fails closed');
  });

  it.each(['passed', 'passed-before'])(
    'stays waiting on %s while another open pull request to main has the commit',
    async (verdict) => {
      const post = await report('success', verdict, {
        pull: livePull(),
        open: [openPull(7), openPull(8)],
      });
      expect([post.state, post.description]).toEqual(['pending', ANOTHER]);
    },
  );

  it.each(['untouched', 'unchanged'])(
    'posts success on %s, which holds for every pull request from this commit to main',
    async (verdict) => {
      const post = await report('success', verdict, {
        pull: livePull(),
        open: [openPull(7), openPull(8)],
      });
      expect(post.state).toBe('success');
    },
  );

  it('does not count a pull request on another commit, or one from a fork, which passes anyway', async () => {
    const post = await report('success', 'passed', {
      pull: livePull(),
      open: [openPull(7), openPull(8, 'd'.repeat(40)), openPull(9, HEAD_SHA, 'fork/r')],
    });
    expect(post.state).toBe('success');
  });

  it.each([
    ['the list cannot be read', { pull: livePull(), failPaths: ['per_page=100'] }],
    ['the list does not hold this pull request', { pull: livePull(), open: [openPull(8)] }],
  ])('ends red and pending when %s', async (_name, fixture) => {
    const result = await runStep('report', passing, fixture);
    expect(result.status).toBe(1);
    expect(result.posts?.map((post) => post.state)).toEqual(['pending']);
  });

  it.each(bothJobs)(
    'fails the %s step after three refused posts and reports nothing as written',
    async (id) => {
      const result = await runStep(id, passing, {
        ...live,
        failPaths: [`/statuses/${HEAD_SHA}`],
      });
      expect(result.status).toBe(1);
      expect(result.outputs.written).toBeUndefined();
      expect(result.posts).toEqual([]);
      expect(result.calls.filter((call) => call.includes('/statuses/'))).toHaveLength(3);
      expect(result.log).toContain('AI Eval fails closed');
    },
  );
});

describe.concurrent('ai-eval.yml keeps the status of a shared commit true', {
  timeout: SUBPROCESS_TEST_TIMEOUT_MS,
}, () => {
  async function lastState(events: [string, Record<string, string>, Fixture][]): Promise<string> {
    let last = '';
    for (const [id, env, fixture] of events) {
      const result = await runStep(id, { ...statusEnv, ...env }, fixture);
      last = result.posts?.at(-1)?.state ?? last;
    }
    return last;
  }

  it('leaves a waiting pull request pending when a closed one with the same commit is labelled', async () => {
    const b: Fixture = { pull: livePull(), open: [openPull(7)] };
    expect(
      await lastState([
        ['pending', {}, b],
        ['report', { RESULT: 'success', VERDICT: 'waiting' }, b],
        ['pending', {}, { pull: livePull('closed') }],
        ['report', { RESULT: 'success', VERDICT: 'closed' }, { pull: livePull('closed') }],
      ]),
    ).toBe('pending');
  });

  it('leaves a waiting pull request pending when one into another base skips the same commit', async () => {
    const a: Fixture = { pull: livePull(), open: [openPull(7)] };
    const other: Fixture = { pull: livePull('open', 'release') };
    expect(
      await lastState([
        ['pending', {}, a],
        ['report', { RESULT: 'success', VERDICT: 'waiting' }, a],
        ['pending', {}, other],
        ['report', { RESULT: 'success', VERDICT: 'untouched' }, other],
      ]),
    ).toBe('pending');
  });
});

describe.concurrent('ai-eval.yml from the markers to the status', {
  timeout: SUBPROCESS_TEST_TIMEOUT_MS,
}, () => {
  const ran: Cache = { key: `ai-eval-ran-${HASH}-100-1`, ref: REF, created_at: '1' };
  const pass: Cache = { key: `ai-eval-pass-${HASH}-100-1`, ref: REF, created_at: '1' };

  async function chain(
    fixture: Fixture,
    { action = 'synchronize', label = '', dependabot = 'false', evalOutcome = 'skipped' } = {},
  ): Promise<{ red: boolean; state: string | undefined }> {
    const decide = await runStep(
      'decide',
      {
        GH_TOKEN: 't',
        REPO: 'o/r',
        REF,
        ACTION: action,
        ADDED_LABEL: label,
        DEPENDABOT: dependabot,
        CONTENT_HASH: HASH,
      },
      fixture,
    );
    const verdict = await runStep('verdict', {
      SOURCE: 'true',
      LIVE: 'true',
      LLM: 'true',
      CONTENT: 'true',
      RUN: decide.outputs.run ?? '',
      EVAL: evalOutcome,
    });
    const red = decide.status !== 0 || verdict.status !== 0 || evalOutcome === 'failure';
    const post = await report(red ? 'failure' : 'success', verdict.outputs.verdict ?? '');
    return { red, state: post.state };
  }

  it.each([
    ['content never evaluated', { caches: [] }, {}, { red: false, state: 'pending' }],
    [
      'content never evaluated, on a Dependabot event',
      { caches: [] },
      { dependabot: 'true' },
      { red: false, state: 'pending' },
    ],
    [
      'another label added',
      { caches: [] },
      { action: 'labeled', label: 'bug' },
      { red: false, state: 'pending' },
    ],
    ['a last eval that failed', { caches: [ran] }, {}, { red: true, state: 'failure' }],
    ['a last eval that passed', { caches: [ran, pass] }, {}, { red: false, state: 'success' }],
    [
      'the label and a passing eval',
      { caches: [] },
      { action: 'labeled', label: LABEL, evalOutcome: 'success' },
      { red: false, state: 'success' },
    ],
    [
      'the label and a failing eval',
      { caches: [] },
      { action: 'labeled', label: LABEL, evalOutcome: 'failure' },
      { red: true, state: 'failure' },
    ],
    [
      'a marker listing that fails',
      { failKeys: ['ai-eval-ran-'] },
      {},
      { red: true, state: 'failure' },
    ],
  ])('ends %s as expected', async (_name, fixture, options, expected) => {
    expect(await chain(fixture as Fixture, options)).toEqual(expected);
  });
});
