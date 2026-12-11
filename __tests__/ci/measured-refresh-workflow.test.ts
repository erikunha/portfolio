import { spawn } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parse } from 'yaml';

// behavioral-test-allow: the artifacts under test ARE the workflow files; the dispatch input, the
// token scope and the step wiring are properties of their YAML. The step scripts run below under
// bash against a fake curl.
interface Step {
  name?: string;
  if?: string;
  uses?: string;
  run?: string;
  env?: Record<string, string>;
}

interface Workflow {
  on?: {
    workflow_dispatch?: {
      inputs?: Record<string, { type?: string; options?: string[]; default?: string }>;
    };
  };
  permissions?: Record<string, string>;
  jobs: Record<string, { 'timeout-minutes'?: number; steps?: Step[]; permissions?: unknown }>;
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
const askSteps = askEval.workflow.jobs['ask-eval']?.steps ?? [];
const askRevalidateStep = askSteps.find((step) => step.name?.includes('live home'));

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
}

function runStep({ step, env: stepEnv, statuses }: Run): Promise<Result> {
  const dir = mkdtempSync(join(sharedDir, 'case-'));
  const calls = join(dir, 'calls.log');
  writeFileSync(calls, '');
  const env: NodeJS.ProcessEnv = {
    NODE_ENV: 'test',
    PATH: `${sharedBin}:${process.env.PATH ?? ''}`,
    RUNNER_TEMP: dir,
    STUB_CALLS: calls,
    STUB_STATUSES: JSON.stringify(statuses ?? {}),
    CANONICAL_HOST: HOST,
    ...stepEnv,
  };
  return new Promise((resolve) => {
    const child = spawn('bash', ['-e', '-c', step?.run ?? 'exit 99'], { env });
    child.stdin.end();
    let log = '';
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => (log += chunk));
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => (log += chunk));
    child.on('error', () => resolve({ status: -1, log, calls: [] }));
    child.on('close', (code) => {
      const lines = readFileSync(calls, 'utf8').split('\n').filter(Boolean);
      resolve({
        status: code ?? -1,
        log,
        calls: lines.map((line) => JSON.parse(line) as Call),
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
    'fails the job when the host is unreachable',
    async () => {
      const result = await dispatch('psi', { [PSI_URL]: 'refused' });
      expect(result.status).toBe(1);
      expect(result.log).toContain('HTTP 000');
    },
    SUBPROCESS_TEST_TIMEOUT_MS,
  );
});

describe('ask-eval.yml: expire the ask metrics after publishing', () => {
  const evalIndex = askSteps.findIndex((step) => step.run === 'pnpm ask:eval');
  const revalidateIndex = askSteps.findIndex((step) => step === askRevalidateStep);

  it('runs after the eval, only when it published, and before the artifact upload', () => {
    expect(evalIndex).toBeGreaterThan(-1);
    expect(revalidateIndex).toBe(evalIndex + 1);
    expect(askRevalidateStep?.if).toBe("env.EVAL_PUBLISH == '1'");
    expect(askSteps[revalidateIndex + 1]?.uses).toContain('actions/upload-artifact@');
    expect(askRevalidateStep?.env?.CRON_SECRET).toBe(expression('secrets.CRON_SECRET'));
    expect(askRevalidateStep?.run).not.toContain('${{');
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
