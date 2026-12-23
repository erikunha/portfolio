import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const SUBPROCESS_TEST_TIMEOUT_MS = 30_000;

type Step = { id?: string; name?: string; run?: string };
type Job = { needs?: string; if?: string; permissions?: Record<string, string>; steps: Step[] };

// behavioral-test-allow: the shell scripts live in smoke.yml and are executed below against a local server and a stand-in for gh
const workflow = parse(
  readFileSync(join(process.cwd(), '.github/workflows/smoke.yml'), 'utf8'),
) as {
  jobs: Record<'smoke' | 'report' | 'indexnow', Job>;
};
const { smoke, report } = workflow.jobs;
const smokeStep = (id: string): string => smoke.steps.find((step) => step.id === id)?.run ?? '';

const SHA = 'a'.repeat(40);
const OTHER_SHA = 'b'.repeat(40);
const RUN_URL = 'https://github.com/o/r/actions/runs/1';
const TITLE = 'Production smoke test found a problem';

let server: Server | undefined;

afterEach(() => {
  server?.close();
  server = undefined;
});

async function serve(status: number, body: string): Promise<string> {
  const listening = createServer((_request, response) => {
    response.writeHead(status, { 'content-type': 'application/json' });
    response.end(body);
  });
  server = listening;
  await new Promise<void>((resolve) => listening.listen(0, '127.0.0.1', resolve));
  return `http://127.0.0.1:${(listening.address() as AddressInfo).port}`;
}

async function run(script: string, env: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), 'smoke-issue-'));
  const outputs = join(dir, 'outputs');
  writeFileSync(outputs, '');
  const code = await new Promise<number | null>((resolve) => {
    const child = spawn('bash', ['-e', '-o', 'pipefail', '-c', script], {
      env: {
        ...process.env,
        GITHUB_OUTPUT: outputs,
        ...env,
        PATH: `${env.GH_DIR ?? dir}:${process.env.PATH}`,
      },
      stdio: 'ignore',
    });
    child.on('close', resolve);
  });
  return { code, outputs: readFileSync(outputs, 'utf8') };
}

async function reportWith(env: Record<string, string>, openIssues: object[]) {
  const dir = mkdtempSync(join(tmpdir(), 'smoke-gh-'));
  const calls = join(dir, 'calls');
  writeFileSync(join(dir, 'issues.json'), JSON.stringify(openIssues));
  writeFileSync(
    join(dir, 'gh'),
    `#!/usr/bin/env bash\nif [ "$2" = "list" ]; then cat "${dir}/issues.json"; else printf '%s\\n' "$*" >> "${calls}"; fi\n`,
  );
  chmodSync(join(dir, 'gh'), 0o755);
  const { code } = await run(report.steps[0]?.run ?? '', {
    GH_DIR: dir,
    RUN_URL,
    DEPLOYED_SHA: SHA,
    ISSUE_TITLE: TITLE,
    SMOKE_RESULT: 'success',
    PROBLEMS: '',
    ...env,
  });
  return { code, calls: existsSync(calls) ? readFileSync(calls, 'utf8').trim().split('\n') : [] };
}

describe('the issue a smoke run leaves', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  const failed = { SMOKE_RESULT: 'failure', PROBLEMS: 'homepage' };
  const body = `Commit ${SHA}: homepage. Run: ${RUN_URL}`;
  const open = { number: 7, title: TITLE };

  it('is opened by the first failure, with the commit, the check and the run', async () => {
    expect(await reportWith(failed, [])).toEqual({
      code: 0,
      calls: [`issue create --title ${TITLE} --body ${body}`],
    });
  });

  it('gets a comment from the next failure, and no second issue', async () => {
    expect((await reportWith(failed, [open])).calls).toEqual([
      `issue comment 7 --body Still failing. ${body}`,
    ]);
  });

  it('is closed by the next run that passes', async () => {
    expect((await reportWith({}, [open])).calls).toEqual([
      `issue close 7 --comment Every check passed for commit ${SHA}. Run: ${RUN_URL}`,
    ]);
  });

  it('is left alone when nothing failed and none is open', async () => {
    expect(await reportWith({}, [{ number: 8, title: `${TITLE} in staging` }])).toEqual({
      code: 0,
      calls: [],
    });
  });

  it('is opened for degraded data although the smoke job passed', async () => {
    const { calls } = await reportWith({ PROBLEMS: 'freshness (stale PageSpeed data)' }, []);
    expect(calls[0]).toContain(`Commit ${SHA}: freshness (stale PageSpeed data).`);
  });

  it('is opened when the smoke job ended before it could name a check', async () => {
    const { calls } = await reportWith({ SMOKE_RESULT: 'cancelled' }, []);
    expect(calls[0]).toContain('the smoke job ended as cancelled before it could name a check');
  });

  it('is written by the only job that may write issues, after every production smoke run', () => {
    expect(report).toMatchObject({ needs: 'smoke', permissions: { issues: 'write' } });
    expect(report.if).toMatch(/^always\(\) &&/);
    const writers = Object.entries(workflow.jobs).filter(([, job]) => job.permissions?.issues);
    expect(writers.map(([name]) => name)).toEqual(['report']);
  });
});

describe('what the smoke job names as a problem', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it('is each failed check and each degraded reading, by step id', async () => {
    const steps = {
      'artifact-healthz': { outcome: 'success', outputs: {} },
      healthz: { outcome: 'success', outputs: { degraded: 'true' } },
      freshness: { outcome: 'success', outputs: { stale: 'true' } },
      homepage: { outcome: 'failure', outputs: {} },
      'ask-route': { outcome: 'skipped', outputs: {} },
    };
    const { outputs } = await run(smokeStep('problems'), { STEPS: JSON.stringify(steps) });
    expect(outputs).toBe(
      'problems=healthz (503, Redis unreachable), freshness (stale PageSpeed data), homepage\n',
    );
  });

  it('can name every check of the job, because each one has an id', () => {
    const last = smoke.steps.findIndex((step) => step.id === 'problems');
    expect(last).toBeGreaterThan(0);
    for (const step of smoke.steps.slice(0, last)) expect(step.id, step.name).toBeTruthy();
  });
});

describe('the deployed commit check', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  const check = async (body: string) =>
    run(smokeStep('deployed-commit'), {
      CANONICAL_HOST: await serve(200, body),
      EXPECTED_SHA: SHA,
      RETRY_SECONDS: '0',
    });

  it('passes when the canonical host serves the deployed commit', async () => {
    expect((await check(JSON.stringify({ status: 'ok', sha: SHA }))).code).toBe(0);
  });

  it.each([
    ['another commit', JSON.stringify({ status: 'ok', sha: OTHER_SHA })],
    ['no commit', '{}'],
    ['a body that is not JSON', 'oops'],
  ])('fails when the canonical host answers with %s', async (_name, body) => {
    expect((await check(body)).code).toBe(1);
  });
});
