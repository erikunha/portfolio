import { spawn } from 'node:child_process';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parse } from 'yaml';

// behavioral-test-allow: the artifacts under test ARE the workflow files; the dispatch input, the
// token scope and the step wiring are properties of their YAML. The step scripts run below under
// bash against a fake curl.
interface Step {
  id?: string;
  name?: string;
  if?: string;
  uses?: string;
  run?: string;
  env?: Record<string, string>;
}

interface Job {
  needs?: string;
  if?: string;
  outputs?: Record<string, string>;
  permissions?: Record<string, string>;
  'timeout-minutes'?: number;
  steps?: Step[];
}

interface Workflow {
  on?: {
    schedule?: { cron: string }[];
    workflow_dispatch?: {
      inputs?: Record<string, { type?: string; options?: string[]; default?: string }>;
    };
  };
  permissions?: Record<string, string>;
  jobs: Record<string, Job>;
}

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;
const expression = (body: string): string => ['${{', body, '}}'].join(' ');
const HOST = 'https://www.erikunha.dev';
const SECRET = 'cron-secret-value-0123456789';
const PSI_URL = `${HOST}/api/psi-refresh`;
const REVALIDATE_URL = `${HOST}/api/measured-revalidate`;

const WORKFLOW_DIR = join(process.cwd(), '.github', 'workflows');
const load = (file: string): { text: string; workflow: Workflow } => {
  const text = readFileSync(join(WORKFLOW_DIR, file), 'utf8');
  return { text, workflow: parse(text) as Workflow };
};

const refresh = load('measured-refresh.yml');
const refreshStep = refresh.workflow.jobs.refresh?.steps?.[0];
const askEval = load('ask-eval.yml');
const askJob = askEval.workflow.jobs['ask-eval'];
const askSteps = askJob?.steps ?? [];
const revalidateJob = askEval.workflow.jobs['revalidate-home'];
const revalidateSteps = revalidateJob?.steps ?? [];
const askRevalidateStep = revalidateSteps.find((step) => step.name?.includes('live home'));
const askEvalStep = askSteps.find((step) => step.id === 'eval');
const askPublishStep = askSteps.find((step) => step.id === 'publish');

// A fake curl that models only the flags the steps use: --request, --header @file, --output,
// --write-out '%{http_code}' and the URL. It records one JSON line per call.
const FAKE_CURL = `#!/usr/bin/env node
const fs = require('node:fs');
const args = process.argv.slice(2);
let method = 'GET';
let header = '';
let output = '';
let url = '';
for (let i = 0; i < args.length; i += 1) {
  const arg = args[i];
  if (arg === '--request') method = args[(i += 1)];
  else if (arg === '--header') header = fs.readFileSync(args[(i += 1)].slice(1), 'utf8').trim();
  else if (arg === '--output') output = args[(i += 1)];
  else if (arg === '--write-out' || arg === '--max-time') i += 1;
  else if (!arg.startsWith('--')) url = arg;
}
fs.appendFileSync(process.env.STUB_CALLS, JSON.stringify({ method, url, header }) + '\\n');
const statuses = JSON.parse(process.env.STUB_STATUSES || '{}');
const status = statuses[url.split('?')[0]] ?? 200;
if (status === 'refused') { process.stderr.write('curl: (7) refused\\n'); process.stdout.write('000'); process.exit(7); }
fs.writeFileSync(output, JSON.stringify({ ok: status < 300, stub: true }));
process.stdout.write(String(status));
`;

interface Call {
  method: string;
  url: string;
  header: string;
}

interface Result {
  status: number;
  log: string;
  calls: Call[];
  outputs: string;
}

let sharedDir = '';
let sharedBin = '';
beforeAll(() => {
  sharedDir = mkdtempSync(join(tmpdir(), 'measured-refresh-bin-'));
  sharedBin = join(sharedDir, 'bin');
  mkdirSync(sharedBin);
  writeFileSync(join(sharedBin, 'curl'), FAKE_CURL);
  chmodSync(join(sharedBin, 'curl'), 0o755);
});
afterAll(() => rmSync(sharedDir, { recursive: true, force: true }));

interface Run {
  step: Step | undefined;
  env: Record<string, string>;
  statuses?: Record<string, number | string> | undefined;
  // Files to place in RUNNER_TEMP before the step runs.
  files?: Record<string, string>;
  extraEnv?: Record<string, string>;
}

function runStep({ step, env: stepEnv, statuses, files, extraEnv }: Run): Promise<Result> {
  const dir = mkdtempSync(join(sharedDir, 'case-'));
  const calls = join(dir, 'calls.log');
  writeFileSync(calls, '');
  const githubOutput = join(dir, 'github-output');
  writeFileSync(githubOutput, '');
  for (const [name, content] of Object.entries(files ?? {}))
    writeFileSync(join(dir, name), content);
  const env: NodeJS.ProcessEnv = {
    NODE_ENV: 'test',
    PATH: `${sharedBin}:${process.env.PATH ?? ''}`,
    RUNNER_TEMP: dir,
    STUB_CALLS: calls,
    STUB_STATUSES: JSON.stringify(statuses ?? {}),
    CANONICAL_HOST: HOST,
    GITHUB_OUTPUT: githubOutput,
    ...extraEnv,
    ...stepEnv,
  };
  return new Promise((resolve) => {
    const child = spawn('bash', ['-e', '-c', step?.run ?? 'exit 99'], { env });
    child.stdin.end();
    let log = '';
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => (log += chunk));
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => (log += chunk));
    child.on('error', () => resolve({ status: -1, log, calls: [], outputs: '' }));
    child.on('close', (code) => {
      const lines = readFileSync(calls, 'utf8').split('\n').filter(Boolean);
      resolve({
        status: code ?? -1,
        log,
        calls: lines.map((line) => JSON.parse(line) as Call),
        outputs: readFileSync(githubOutput, 'utf8'),
      });
    });
  });
}

const dispatch = (target: string, statuses?: Run['statuses'], secret = SECRET) =>
  runStep({ step: refreshStep, env: { CRON_SECRET: secret, TARGET: target }, statuses });

const bearer = `Authorization: Bearer ${SECRET}`;

describe('measured-refresh.yml: trigger and token', () => {
  const { workflow, text } = refresh;

  it('runs only on dispatch, with a psi, ask, all choice that defaults to psi', () => {
    expect(Object.keys(workflow.on ?? {})).toEqual(['workflow_dispatch']);
    const target = workflow.on?.workflow_dispatch?.inputs?.target;
    expect(target?.type).toBe('choice');
    expect(target?.options).toEqual(['psi', 'ask', 'all']);
    expect(target?.default).toBe('psi');
  });

  it('holds a read-only token, a job timeout and no third-party action', () => {
    expect(workflow.permissions).toEqual({ contents: 'read' });
    expect(workflow.jobs.refresh?.permissions).toBeUndefined();
    expect(workflow.jobs.refresh?.['timeout-minutes']).toBeGreaterThan(0);
    expect(refresh.workflow.jobs.refresh?.steps?.filter((step) => step.uses)).toEqual([]);
  });

  it('passes the secret and the input through env, never interpolated into the script', () => {
    expect(refreshStep?.env?.CRON_SECRET).toBe(expression('secrets.CRON_SECRET'));
    expect(refreshStep?.env?.TARGET).toBe(expression('inputs.target'));
    expect(refreshStep?.run).not.toContain('${{');
    expect(text).toContain('https://www.erikunha.dev');
  });
});

describe('measured-refresh.yml: the step script', () => {
  it(
    'fails closed with a clear message when CRON_SECRET is missing and calls nothing',
    async () => {
      const result = await dispatch('all', undefined, '');
      expect(result.status).toBe(1);
      expect(result.log).toContain('CRON_SECRET is not set');
      expect(result.calls).toEqual([]);
    },
    SUBPROCESS_TEST_TIMEOUT_MS,
  );

  it(
    'rejects a target outside psi, ask, all and calls nothing',
    async () => {
      const result = await dispatch('psi; echo pwned');
      expect(result.status).toBe(1);
      expect(result.calls).toEqual([]);
    },
    SUBPROCESS_TEST_TIMEOUT_MS,
  );

  it.each([
    ['psi', [{ method: 'GET', url: PSI_URL, header: bearer }]],
    ['ask', [{ method: 'POST', url: `${REVALIDATE_URL}?target=ask`, header: bearer }]],
    [
      'all',
      [
        { method: 'GET', url: PSI_URL, header: bearer },
        { method: 'POST', url: `${REVALIDATE_URL}?target=all`, header: bearer },
      ],
    ],
  ])(
    'target=%s calls the right endpoints with the bearer and succeeds on 2xx',
    async (target, expected) => {
      const result = await dispatch(target);
      expect(result.status).toBe(0);
      expect(result.calls).toEqual(expected);
      expect(result.log).not.toContain(SECRET);
    },
    SUBPROCESS_TEST_TIMEOUT_MS,
  );

  it(
    'fails the job on a non-2xx and prints the status and a body summary',
    async () => {
      const result = await dispatch('psi', { [PSI_URL]: 500 });
      expect(result.status).toBe(1);
      expect(result.log).toContain('psi-refresh: HTTP 500');
      expect(result.log).toContain('"stub":true');
      expect(result.log).not.toContain(SECRET);
    },
    SUBPROCESS_TEST_TIMEOUT_MS,
  );

  it(
    'fails on a 401 from the revalidate route',
    async () => {
      const result = await dispatch('ask', { [REVALIDATE_URL]: 401 });
      expect(result.status).toBe(1);
      expect(result.log).toContain('HTTP 401');
    },
    SUBPROCESS_TEST_TIMEOUT_MS,
  );

  it(
    'target=all still revalidates after a failed psi-refresh, then fails the job',
    async () => {
      const result = await dispatch('all', { [PSI_URL]: 500 });
      expect(result.status).toBe(1);
      expect(result.calls.map((call) => call.url)).toEqual([
        PSI_URL,
        `${REVALIDATE_URL}?target=all`,
      ]);
    },
    SUBPROCESS_TEST_TIMEOUT_MS,
  );

  it(
    'target=all prints no body for a second call that gets no response, not the first call body',
    async () => {
      const result = await dispatch('all', { [REVALIDATE_URL]: 'refused' });
      expect(result.status).toBe(1);
      expect(result.calls).toHaveLength(2);
      expect(result.log).toContain('psi-refresh: HTTP 200');
      expect(result.log).toContain('measured-revalidate (all): HTTP 000');
      // The stub body appears once, under the first call only.
      expect(result.log.match(/"stub":true/g)).toHaveLength(1);
      const afterSecond = result.log.slice(result.log.indexOf('measured-revalidate (all)'));
      expect(afterSecond).not.toContain('"stub":true');
    },
    SUBPROCESS_TEST_TIMEOUT_MS,
  );

  it(
    'fails the job when the host is unreachable',
    async () => {
      const result = await dispatch('psi', { [PSI_URL]: 'refused' });
      expect(result.status).toBe(1);
      expect(result.log).toContain('HTTP 000');
    },
    SUBPROCESS_TEST_TIMEOUT_MS,
  );
});

// Evaluates an `if` the way Actions does for the status functions and the needs and steps
// contexts the ask-eval workflow uses. It models only: cancelled(), success(), always(),
// failure(), needs.<job>.result, needs.<job>.outputs.<name>, steps.<id>.outcome, !, && and
// ==/!= against a string literal.
interface Context {
  evalJob: 'success' | 'failure' | 'cancelled' | 'skipped';
  publishAttempted: string;
  evalStep?: 'success' | 'failure' | 'skipped';
  cancelled?: boolean;
}

function conditionHolds(condition: string | undefined, state: Context): boolean {
  const source = (condition ?? '').replace(/^\$\{\{\s*|\s*\}\}$/g, '');
  const js = source
    .replace(/needs\.([\w-]+)\./g, "needs['$1'].")
    .replace(/steps\.([\w-]+)\./g, "steps['$1'].");
  const needs = {
    'ask-eval': { result: state.evalJob, outputs: { publish_attempted: state.publishAttempted } },
  };
  const steps = { eval: { outcome: state.evalStep ?? 'success' } };
  const cancelled = (): boolean => state.cancelled === true;
  const success = (): boolean => !cancelled() && state.evalJob === 'success';
  const failure = (): boolean => !cancelled() && state.evalJob === 'failure';
  const always = (): boolean => true;
  const run = new Function(
    'needs',
    'steps',
    'cancelled',
    'success',
    'failure',
    'always',
    `return (${js});`,
  );
  return Boolean(run(needs, steps, cancelled, success, failure, always));
}

const GATE_FAILED_AFTER_PUBLISH: Context = { evalJob: 'failure', publishAttempted: 'true' };

describe('ask-eval.yml: the eval job', () => {
  it('holds the publish credentials but never CRON_SECRET', () => {
    const serialized = JSON.stringify(askJob);
    expect(serialized).not.toContain('CRON_SECRET');
    expect(serialized).toContain('EVAL_PUBLISH_REDIS_REST_TOKEN');
  });

  it('exposes a job output taken from a step that follows the eval step', () => {
    expect(askJob?.outputs?.publish_attempted).toBe(expression('steps.publish.outputs.attempted'));
    expect(askSteps.indexOf(askPublishStep as Step)).toBe(
      askSteps.indexOf(askEvalStep as Step) + 1,
    );
  });

  it.each<[string, Context, boolean]>([
    [
      'the eval step passed',
      { evalJob: 'success', publishAttempted: '', evalStep: 'success' },
      true,
    ],
    [
      'the eval step failed on the gate after publishing',
      { ...GATE_FAILED_AFTER_PUBLISH, evalStep: 'failure' },
      true,
    ],
    [
      'an earlier step failed and the eval step was skipped',
      { evalJob: 'failure', publishAttempted: '', evalStep: 'skipped' },
      false,
    ],
    [
      'the run was cancelled',
      { evalJob: 'cancelled', publishAttempted: '', cancelled: true },
      false,
    ],
  ])('the record step, when %s, runs: %s', (_name, state, expected) => {
    expect(conditionHolds(askPublishStep?.if, state)).toBe(expected);
  });

  it.each([
    ['on main', '1', 'attempted=true'],
    ['off main (a dispatch from another branch)', '', 'attempted=false'],
  ])(
    'records %s as %s',
    async (_name, publish, expected) => {
      const record = await runStep({ step: askPublishStep, env: { EVAL_PUBLISH: publish } });
      expect(record.status).toBe(0);
      expect(record.outputs.trim()).toBe(expected);
    },
    SUBPROCESS_TEST_TIMEOUT_MS,
  );
});

describe('ask-eval.yml: expire the ask metrics after publishing', () => {
  it('is its own job after the eval, with no checkout, install or third-party action', () => {
    expect(revalidateJob?.needs).toBe('ask-eval');
    expect(revalidateSteps).toHaveLength(1);
    expect(revalidateSteps.filter((step) => step.uses)).toEqual([]);
    const text = JSON.stringify(revalidateJob);
    expect(text).not.toContain('checkout');
    expect(text).not.toContain('pnpm');
    expect(text).not.toContain('./.github/actions/setup');
  });

  it('holds a read-only token and a timeout, and is the only job with CRON_SECRET', () => {
    expect(revalidateJob?.permissions).toEqual({ contents: 'read' });
    expect(revalidateJob?.['timeout-minutes']).toBeGreaterThan(0);
    expect(askRevalidateStep?.env?.CRON_SECRET).toBe(expression('secrets.CRON_SECRET'));
    expect(askRevalidateStep?.run).not.toContain('${{');
    expect(askEval.text.match(/CRON_SECRET: /g)).toHaveLength(1);
  });

  it('runs when the eval gate fails after it published', () => {
    expect(conditionHolds(revalidateJob?.if, GATE_FAILED_AFTER_PUBLISH)).toBe(true);
  });

  it.each<[string, Context, boolean]>([
    ['the eval passed on main', { evalJob: 'success', publishAttempted: 'true' }, true],
    ['the eval passed off main', { evalJob: 'success', publishAttempted: 'false' }, false],
    [
      'the eval failed before its step ran',
      { evalJob: 'failure', publishAttempted: 'false' },
      false,
    ],
    ['the eval job was skipped', { evalJob: 'skipped', publishAttempted: 'true' }, false],
    [
      'the run was cancelled after a publish',
      { evalJob: 'cancelled', publishAttempted: 'true', cancelled: true },
      false,
    ],
  ])('when %s, the revalidate job runs: %s', (_name, state, expected) => {
    expect(conditionHolds(revalidateJob?.if, state)).toBe(expected);
  });

  it('is caught when the condition is a plain success() (mutation)', () => {
    const mutated = (revalidateJob?.if ?? '').replace('!cancelled()', 'success()');
    expect(mutated).not.toBe(revalidateJob?.if);
    expect(conditionHolds(mutated, GATE_FAILED_AFTER_PUBLISH)).toBe(false);
    const plain = expression("success() && needs.ask-eval.outputs.publish_attempted == 'true'");
    expect(conditionHolds(plain, GATE_FAILED_AFTER_PUBLISH)).toBe(false);
  });

  it(
    'skips with a notice and exits 0 when CRON_SECRET is absent',
    async () => {
      const result = await runStep({ step: askRevalidateStep, env: { CRON_SECRET: '' } });
      expect(result.status).toBe(0);
      expect(result.log).toContain('::notice::');
      expect(result.calls).toEqual([]);
    },
    SUBPROCESS_TEST_TIMEOUT_MS,
  );

  it(
    'posts target=ask with the bearer',
    async () => {
      const result = await runStep({ step: askRevalidateStep, env: { CRON_SECRET: SECRET } });
      expect(result.status).toBe(0);
      expect(result.calls).toEqual([
        { method: 'POST', url: `${REVALIDATE_URL}?target=ask`, header: bearer },
      ]);
      expect(result.log).not.toContain(SECRET);
    },
    SUBPROCESS_TEST_TIMEOUT_MS,
  );

  it.each([401, 500, 'refused'])(
    'never fails the eval when the call answers %s, it warns',
    async (status) => {
      const result = await runStep({
        step: askRevalidateStep,
        env: { CRON_SECRET: SECRET },
        statuses: { [REVALIDATE_URL]: status },
      });
      expect(result.status).toBe(0);
      expect(result.log).toContain('::warning::');
    },
    SUBPROCESS_TEST_TIMEOUT_MS,
  );
});

const PAID_EVAL = /\bask:eval\b|evals\/ask\/runner|\bask-eval\.yml\b/;

describe('the paid eval has no schedule', () => {
  const callers = readdirSync(WORKFLOW_DIR)
    .map((file) => ({ file, ...load(file) }))
    .filter(({ text }) => PAID_EVAL.test(text));

  it('starts ask-eval.yml only by hand', () => {
    expect(Object.keys(askEval.workflow.on ?? {})).toEqual(['workflow_dispatch']);
  });

  it('schedules no workflow that runs or starts the paid eval', () => {
    expect(callers.map(({ file }) => file)).toEqual(
      expect.arrayContaining(['ai-eval.yml', 'ask-eval.yml']),
    );
    expect(
      callers.filter(({ workflow }) => workflow.on?.schedule !== undefined).map(({ file }) => file),
    ).toEqual([]);
  });
});
