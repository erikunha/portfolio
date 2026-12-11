import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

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
const FAILED_MESSAGE = `LLM content ${HASH} last failed; push a fix or re-add the label to rerun`;
const expression = (body: string): string => ['${{', body, '}}'].join(' ');

const text = readFileSync(join(process.cwd(), '.github', 'workflows', 'ai-eval.yml'), 'utf8');
const workflow = parse(text) as Workflow;
const job = workflow.jobs['ai-eval'];
const steps = job?.steps ?? [];
const byId = (id: string): Step | undefined => steps.find((step) => step.id === id);
const scriptOf = (id: string): string => byId(id)?.run ?? '';

interface Cache {
  key: string;
  ref?: string;
  created_at?: string;
}

interface Fixture {
  pull?: unknown;
  caches?: Cache[];
  cachesBody?: unknown;
  failPaths?: string[];
  failKeys?: string[];
  answer?: string;
}

// A fake gh that models only the two documented REST reads the job makes:
// GET /repos/{owner}/{repo}/pulls/{number} and GET /repos/{owner}/{repo}/actions/caches,
// whose key parameter is an explicit key or a prefix and whose ref parameter
// narrows to one ref. --jq runs through jq, as gh does through its built-in jq.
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
  if (arg === '-X') method = args[(i += 1)];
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
let body;
if (/^repos\\/[^/]+\\/[^/]+\\/pulls\\/\\d+$/.test(path) && method === 'GET') {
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
}

function runStep(id: string, env: Record<string, string>, fixture: Fixture = {}): Result {
  const dir = mkdtempSync(join(tmpdir(), 'ai-eval-step-'));
  const bin = join(dir, 'bin');
  const output = join(dir, 'gh_output');
  const calls = join(dir, 'calls');
  const fixtureFile = join(dir, 'fixture.json');
  try {
    spawnSync('mkdir', [bin]);
    writeFileSync(join(bin, 'gh'), FAKE_GH);
    writeFileSync(join(bin, 'sleep'), `#!/bin/sh\necho "sleep $*" >> "$STUB_CALLS"\n`);
    chmodSync(join(bin, 'gh'), 0o755);
    chmodSync(join(bin, 'sleep'), 0o755);
    writeFileSync(fixtureFile, JSON.stringify(fixture));
    writeFileSync(calls, '');
    // Functions win over PATH, so a gh or sleep earlier on a developer PATH cannot shadow the fakes.
    const fakes = `gh() { "${bin}/gh" "$@"; }\nsleep() { "${bin}/sleep" "$@"; }\n`;
    const result = spawnSync('bash', ['-e', '-c', `${fakes}${scriptOf(id)}`], {
      cwd: dir,
      encoding: 'utf8',
      env: {
        NODE_ENV: 'test',
        PATH: `${bin}:${process.env.PATH ?? ''}`,
        GITHUB_OUTPUT: output,
        STUB_CALLS: calls,
        STUB_FIXTURE: fixtureFile,
        ...env,
      },
    });
    const written = existsSync(output) ? readFileSync(output, 'utf8') : '';
    return {
      status: result.status ?? -1,
      log: result.stdout + result.stderr,
      outputs: Object.fromEntries(
        written
          .split('\n')
          .filter(Boolean)
          .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]),
      ),
      calls: readFileSync(calls, 'utf8').split('\n').filter(Boolean),
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('ai-eval.yml is one always-reporting check', () => {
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

  it('has a single job named AI Eval, the required-check context, with no job-level if', () => {
    expect(Object.keys(workflow.jobs)).toEqual(['ai-eval']);
    expect(job?.name).toBe('AI Eval');
    expect(job).not.toHaveProperty('if');
    expect(job).not.toHaveProperty('needs');
    expect(job).not.toHaveProperty('continue-on-error');
  });

  it('holds read scopes only: contents, the cache listing and the pull request read', () => {
    expect(workflow.permissions).toEqual({ contents: 'read' });
    expect(job?.permissions).toEqual({
      contents: 'read',
      actions: 'read',
      'pull-requests': 'read',
    });
    expect(text).not.toMatch(/:\s*write\b/);
  });

  it('runs one event of a pull request at a time and never cancels a running paid eval', () => {
    expect(workflow.concurrency).toEqual({
      group: `ai-eval-${expression('github.event.pull_request.number')}`,
      'cancel-in-progress': false,
    });
  });

  it('passes every event value to a script through env, never into the script body', () => {
    for (const step of steps) expect(step.run ?? '', step.name).not.toContain('${{');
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
    for (const step of [byId('hash'), byId('decide')]) {
      expect(ifOf(step)).toBe("steps.llm.outputs.continue == 'true'");
    }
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
    expect(text).not.toContain('lib/ask/');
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

  it('reads the state and labels through the API and the event action and added label from the event', () => {
    expect(text).not.toContain('github.event.pull_request.labels');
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
    expect(paid?.env?.AI_GATEWAY_API_KEY).toBe(expression('secrets.AI_GATEWAY_API_KEY_BUILD'));
    expect(paid).not.toHaveProperty('continue-on-error');
    const before = steps.slice(0, steps.indexOf(paid as Step));
    expect(JSON.stringify(before)).not.toContain('secrets.');
  });

  it('feeds the verdict from every guard and the eval outcome', () => {
    expect(byId('verdict')?.env).toEqual({
      SOURCE: expression('steps.source.outputs.continue'),
      LIVE: expression('steps.pr.outputs.continue'),
      LLM: expression('steps.llm.outputs.continue'),
      RUN: expression('steps.decide.outputs.run'),
      EVAL: expression('steps.eval.outcome'),
    });
  });
});

describe('ai-eval.yml skip paths', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  const same = { HEAD_REPO: 'o/r', BASE_REPO: 'o/r', ACTOR: 'owner' };

  it('continues for a same-repository pull request a person opened', () => {
    const result = runStep('source', same);
    expect(result.status).toBe(0);
    expect(result.outputs.continue).toBe('true');
  });

  it('continues for a Dependabot pull request when a person triggered the event, whose run can read the secret', () => {
    const result = runStep('source', same);
    expect(byId('source')?.env).toEqual({
      HEAD_REPO: expression('github.event.pull_request.head.repo.full_name'),
      BASE_REPO: expression('github.repository'),
      ACTOR: expression('github.actor'),
    });
    expect(result.outputs).toEqual({ continue: 'true', dependabot: 'false' });
  });

  it('goes on to the marker decision, marked, when Dependabot triggered the event', () => {
    const result = runStep('source', { ...same, ACTOR: 'dependabot[bot]' });
    expect(result.status).toBe(0);
    expect(result.outputs).toEqual({ continue: 'true', dependabot: 'true' });
    expect(result.log).toMatch(/never pay/);
  });

  it('detects Dependabot by the actor only, never by the pull request author or a look-alike', () => {
    expect(text).not.toMatch(/pull_request\.user|github\.event\.sender|github\.triggering_actor/);
    for (const actor of ['dependabot', 'dependabot[bot]x', 'Dependabot[bot]', 'owner']) {
      const result = runStep('source', { ...same, ACTOR: actor });
      expect(result.outputs.dependabot, actor).toBe('false');
    }
  });

  it.each([
    ['a fork', { HEAD_REPO: 'fork/r' }, /fork \(fork\/r\)/],
    ['a deleted fork', { HEAD_REPO: '' }, /fork \(deleted\)/],
  ])('skips %s with success and a logged reason', (_name, change, reason) => {
    const result = runStep('source', { ...same, ...change });
    expect(result.status).toBe(0);
    expect(result.outputs.continue).toBe('false');
    expect(result.log).toMatch(/AI Eval skipped/);
    expect(result.log).toMatch(reason);
  });

  const prEnv = { GH_TOKEN: 't', REPO: 'o/r', PR_NUMBER: '7' };
  const pull = (state: string, merged: boolean, labels: string[]) => ({
    pull: { state, merged, labels: labels.map((name) => ({ name })) },
  });

  it('reads the pull request live and continues when it is open and labelled', () => {
    const result = runStep('pr', prEnv, pull('open', false, ['bug', LABEL]));
    expect(result.status).toBe(0);
    expect(result.outputs.continue).toBe('true');
    expect(result.calls).toEqual([expect.stringMatching(/^api repos\/o\/r\/pulls\/7 --jq /)]);
  });

  it.each([
    ['closed', false, [LABEL], /is closed/],
    ['closed', true, [LABEL], /is closed/],
    ['open', false, ['bug'], /does not carry the ai-eval label/],
    ['open', false, [], /does not carry the ai-eval label/],
    ['open', false, ['ai-eval-extra', 'not-ai-eval'], /does not carry the ai-eval label/],
  ])(
    'skips a %s pull request (merged %s, labels %j) with success',
    (state, merged, labels, reason) => {
      const result = runStep('pr', prEnv, pull(state, merged, labels));
      expect(result.status).toBe(0);
      expect(result.outputs.continue).toBe('false');
      expect(result.log).toMatch(reason);
    },
  );

  it('continues when the diff touches the LLM path and skips with a reason when it does not', () => {
    expect(runStep('llm', { AI_CHANGED: 'true' }).outputs.continue).toBe('true');
    const skipped = runStep('llm', { AI_CHANGED: 'false' });
    expect(skipped.status).toBe(0);
    expect(skipped.outputs.continue).toBe('false');
    expect(skipped.log).toContain('does not touch the LLM path');
  });
});

describe('ai-eval.yml fails closed on every read', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  const prEnv = { GH_TOKEN: 't', REPO: 'o/r', PR_NUMBER: '7' };

  it.each([
    ['the API call fails', { failPaths: ['/pulls/7'] }],
    ['the labels are missing', { pull: { state: 'open', merged: false } }],
    ['the state is missing', { pull: { merged: false, labels: [{ name: LABEL }] } }],
    [
      'the state is unknown',
      { pull: { state: 'draft', merged: false, labels: [{ name: LABEL }] } },
    ],
    ['merged is missing', { pull: { state: 'open', labels: [{ name: LABEL }] } }],
    ['an open pull request is merged', { pull: { state: 'open', merged: true, labels: [] } }],
    ['the body is not an object', { pull: 'oops' }],
    ['the answer has no label field', { answer: 'open false\n' }],
    ['the label answer is unknown', { answer: 'open false maybe\n' }],
    ['the answer has an extra field', { answer: 'open false true extra\n' }],
    ['the answer is empty', { answer: '' }],
  ])('fails the pull request read when %s', (_name, fixture) => {
    const result = runStep('pr', prEnv, fixture as Fixture);
    expect(result.status).not.toBe(0);
    expect(result.outputs.continue).toBeUndefined();
    expect(result.log).toContain('AI Eval fails closed');
  });

  it.each(['', 'maybe'])('fails when detect-changes gave no ai answer (%j)', (answer) => {
    const result = runStep('llm', { AI_CHANGED: answer });
    expect(result.status).toBe(1);
    expect(result.outputs.continue).toBeUndefined();
  });
});

describe('ai-eval.yml decision on the markers', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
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
    ['reopened', ''],
    ['labeled', 'bug'],
  ];

  it('runs when the ai-eval label is added, without reading a marker, even after a pass', () => {
    const result = runStep('decide', env('labeled', LABEL), {
      caches: [ran('100', T1), pass('100', T2)],
    });
    expect(result.status).toBe(0);
    expect(result.outputs.run).toBe('true');
    expect(result.calls).toEqual([]);
    expect(result.log).toContain('label was added');
  });

  it('runs when the ai-eval label is added after a failure, so a re-label reruns', () => {
    const result = runStep('decide', env('labeled', LABEL), { caches: [ran('100', T1)] });
    expect(result.outputs.run).toBe('true');
  });

  it.each(NON_LABEL_EVENTS)(
    'runs on %s (label %j) when the hash has no run yet',
    (action, label) => {
      const result = runStep('decide', env(action, label), {
        caches: [
          ran('90', T1, OTHER_HASH),
          pass('90', T1, OTHER_HASH),
          ran('91', T1, HASH, 'refs/pull/8/merge'),
        ],
      });
      expect(result.status).toBe(0);
      expect(result.outputs.run).toBe('true');
      expect(result.log).toContain(`LLM content ${HASH} has no eval run`);
    },
  );

  it.each(NON_LABEL_EVENTS)(
    'skips %s (label %j) with success when the last run passed',
    (action, label) => {
      const result = runStep('decide', env(action, label), {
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
    (action, label) => {
      const result = runStep('decide', env(action, label), { caches: [ran('100', T1)] });
      expect(result.status).toBe(1);
      expect(result.outputs.run).toBeUndefined();
      expect(result.log).toContain(`::error::${FAILED_MESSAGE}`);
    },
  );

  it('keeps the check red when a re-label run failed after an earlier pass of the same hash', () => {
    const result = runStep('decide', env('synchronize'), {
      caches: [ran('100', T1), pass('100', T1), ran('200', T3)],
    });
    expect(result.status).toBe(1);
    expect(result.log).toContain(FAILED_MESSAGE);
  });

  it('passes when the newest run of the hash passed after an earlier failure', () => {
    const result = runStep('decide', env('synchronize'), {
      caches: [ran('300', T3), ran('100', T1), pass('300', T3)],
    });
    expect(result.outputs.run).toBe('false');
  });

  it('picks the last run by creation time, so a re-run attempt of an older run counts as the newest', () => {
    const result = runStep('decide', env('synchronize'), {
      caches: [
        ran('200', T2),
        pass('200', T2),
        { ...ran('100', T3), key: `ai-eval-ran-${HASH}-100-2` },
      ],
    });
    expect(result.status).toBe(1);
    expect(result.log).toContain(FAILED_MESSAGE);
  });

  it('does not take a pass of another run of the same hash as the pass of the last run', () => {
    const result = runStep('decide', env('synchronize'), {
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
  ])('fails closed when %s', (_name, fixture) => {
    const result = runStep('decide', env('synchronize'), fixture as Fixture);
    expect(result.status).toBe(1);
    expect(result.outputs.run).toBeUndefined();
    expect(result.log).toContain('AI Eval fails closed');
  });

  it.each([
    ['an empty hash', { CONTENT_HASH: '' }],
    ['a short hash', { CONTENT_HASH: 'abc' }],
    ['a non-pull-request ref', { REF: 'refs/heads/main' }],
  ])('fails closed on %s, before any read or a forced run', (_name, change) => {
    const result = runStep('decide', { ...env('labeled', LABEL), ...change });
    expect(result.status).toBe(1);
    expect(result.outputs.run).toBeUndefined();
    expect(result.calls).toEqual([]);
  });

  it('lists only this pull request ref, by the ran prefix of this hash, on one full page', () => {
    const result = runStep('decide', env('synchronize'), { caches: [] });
    expect(result.calls).toEqual([
      expect.stringContaining(
        `api -X GET repos/o/r/actions/caches -f key=ai-eval-ran-${HASH}- -f ref=${REF} -F per_page=100 --jq`,
      ),
    ]);
  });
});

describe('ai-eval.yml decision on a Dependabot-triggered event', {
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
    (action, label) => {
      const result = runStep('decide', env(action, label), { caches: [ran('100', T1)] });
      expect(result.status).toBe(1);
      expect(result.outputs.run).toBeUndefined();
      expect(result.log).toContain(`::error::${FAILED_MESSAGE}`);
    },
  );

  it('fails when the newest run of the hash failed after an older pass', () => {
    const result = runStep('decide', env('synchronize'), {
      caches: [ran('100', T1), pass('100', T1), ran('200', T2)],
    });
    expect(result.status).toBe(1);
    expect(result.log).toContain(FAILED_MESSAGE);
  });

  it.each(EVENTS)('skips %s (label %j) with success when the last eval passed', (action, label) => {
    const result = runStep('decide', env(action, label), {
      caches: [ran('100', T1), pass('100', T2)],
    });
    expect(result.status).toBe(0);
    expect(result.outputs.run).toBe('false');
    expect(result.log).toMatch(
      /AI Eval skipped: the last eval of LLM content a+ \(run 100-1\) passed/,
    );
  });

  it.each(EVENTS)(
    'skips %s (label %j) with success and never pays when the hash has no run',
    (action, label) => {
      const result = runStep('decide', env(action, label), { caches: [] });
      expect(result.status).toBe(0);
      expect(result.outputs.run).toBe('false');
      expect(result.log).toMatch(/has no eval run, and a Dependabot-triggered run never pays/);
    },
  );

  it('reads the markers even for the ai-eval label, and never forces a run', () => {
    const result = runStep('decide', env('labeled', LABEL), {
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
  ])('fails closed when %s', (_name, fixture) => {
    const result = runStep('decide', env('synchronize'), fixture as Fixture);
    expect(result.status).toBe(1);
    expect(result.outputs.run).toBeUndefined();
    expect(result.log).toContain('AI Eval fails closed');
  });

  it.each(['', 'maybe', 'True'])('fails closed on an unknown Dependabot answer (%j)', (answer) => {
    const result = runStep('decide', { ...env('synchronize'), DEPENDABOT: answer }, { caches: [] });
    expect(result.status).toBe(1);
    expect(result.outputs.run).toBeUndefined();
  });

  it('never answers run=true, whatever the markers say', () => {
    for (const caches of [[], [ran('1', T1)], [ran('1', T1), pass('1', T2)]]) {
      for (const [action, label] of EVENTS) {
        const result = runStep('decide', env(action, label), { caches });
        expect(result.outputs.run, `${action} ${label}`).not.toBe('true');
      }
    }
  });
});

describe('ai-eval.yml confirms the started marker before paying', {
  timeout: SUBPROCESS_TEST_TIMEOUT_MS,
}, () => {
  const KEY = `ai-eval-ran-${HASH}-500-1`;
  const env = { GH_TOKEN: 't', REPO: 'o/r', REF, STARTED_KEY: KEY };

  it('goes on when the marker is visible', () => {
    const result = runStep('started', env, { caches: [{ key: KEY, ref: REF }] });
    expect(result.status).toBe(0);
    expect(result.calls.filter((call) => call.startsWith('sleep'))).toEqual([]);
  });

  it('fails before the eval when the marker never shows up, after retrying', () => {
    const result = runStep('started', env, { caches: [{ key: `${KEY}0`, ref: REF }] });
    expect(result.status).toBe(1);
    expect(result.log).toContain('fails closed before paying');
    expect(result.calls.filter((call) => call.startsWith('api'))).toHaveLength(5);
  });

  it('fails when the marker read fails', () => {
    const result = runStep('started', env, { failKeys: ['ai-eval-ran-'] });
    expect(result.status).toBe(1);
    expect(result.log).toContain('AI Eval fails closed');
  });
});

describe('ai-eval.yml verdict', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  const all = { SOURCE: 'true', LIVE: 'true', LLM: 'true', RUN: 'true', EVAL: 'success' };

  it.each([
    ['a fork or Dependabot skip', { SOURCE: 'false', LIVE: '', LLM: '', RUN: '', EVAL: '' }],
    ['a closed or unlabelled skip', { LIVE: 'false', LLM: '', RUN: '', EVAL: '' }],
    ['a diff off the LLM path', { LLM: 'false', RUN: '', EVAL: '' }],
    ['a last run that passed', { RUN: 'false', EVAL: 'skipped' }],
    ['an eval that passed', {}],
  ])('reports success for %s', (_name, change) => {
    expect(runStep('verdict', { ...all, ...change }).status).toBe(0);
  });

  it.each([
    ['an eval that failed', { EVAL: 'failure' }],
    ['an eval that was cancelled', { EVAL: 'cancelled' }],
    ['an eval that never ran', { EVAL: 'skipped' }],
    ['a decision that failed', { RUN: '', EVAL: '' }],
    ['a source step that gave no answer', { SOURCE: '' }],
    ['a pull request read that failed', { LIVE: '' }],
    ['a change detection that failed', { LLM: '' }],
    ['a guard with an unknown answer', { LIVE: 'yes' }],
  ])('reports failure for %s', (_name, change) => {
    const result = runStep('verdict', { ...all, ...change });
    expect(result.status).toBe(1);
    expect(result.log).toContain('AI Eval fails closed');
  });
});
