import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

// behavioral-test-allow: the step's shell script lives in smoke.yml and is executed below with a fake curl
const SUBPROCESS_TEST_TIMEOUT_MS = 30_000;
const EXECUTABLE_MODE = 0o755;
const TOKEN = 'header.payload.signature';
const TOKEN_URL = 'https://token.example.test/request?v=1';
const DEPLOYMENT = 'https://erikunha-abc123-erikunha-projects.vercel.app';

const workflow = parse(
  readFileSync(join(process.cwd(), '.github', 'workflows', 'smoke.yml'), 'utf8'),
) as {
  jobs: Record<
    string,
    { permissions?: Record<string, string>; steps: { id?: string; run?: string }[] }
  >;
};
const script = workflow.jobs.smoke?.steps.find((step) => step.id === 'artifact-healthz')?.run ?? '';

const FAKE_CURL = `#!/usr/bin/env bash
printf '%s\\n' "$*" >> "$CALLS"
case "$*" in
  *token.example.test*) [ -n "$TOKEN_BODY" ] || exit 22; printf '%s' "$TOKEN_BODY" ;;
  *) printf '%s' "$HTTP_CODE" ;;
esac
`;

async function probe({
  url = DEPLOYMENT,
  httpCode = '200',
  tokenBody = JSON.stringify({ value: TOKEN }),
} = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'smoke-artifact-'));
  writeFileSync(join(dir, 'curl'), FAKE_CURL, { mode: EXECUTABLE_MODE });
  const calls = join(dir, 'calls');
  const env = {
    ...process.env,
    PATH: `${dir}${delimiter}${process.env.PATH}`,
    CALLS: calls,
    HTTP_CODE: httpCode,
    TOKEN_BODY: tokenBody,
    DEPLOY_URL: url,
    ACTIONS_ID_TOKEN_REQUEST_URL: TOKEN_URL,
    ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'request-token',
  };
  return new Promise<{ code: number | null; output: string; calls: string[] }>((resolve) => {
    const child = spawn('bash', ['-e', '-o', 'pipefail', '-c', script], { env });
    let output = '';
    child.stdout.on('data', (chunk) => {
      output += chunk;
    });
    child.stderr.on('data', (chunk) => {
      output += chunk;
    });
    child.on('close', (code) =>
      resolve({
        code,
        output,
        calls: existsSync(calls) ? readFileSync(calls, 'utf8').trim().split('\n') : [],
      }),
    );
  });
}

describe('smoke.yml new deployment step', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it('reads the health of the new deployment with a token of this run', async () => {
    const { code, calls } = await probe();
    expect(code).toBe(0);
    expect(calls.at(-1)).toContain(`x-vercel-trusted-oidc-idp-token: ${TOKEN}`);
    expect(calls.at(-1)).toContain(`${DEPLOYMENT}/api/healthz`);
  });

  it('never writes the token to the log', async () => {
    const { output } = await probe();
    expect(output).toContain('Artifact health check status');
    expect(output).not.toContain(TOKEN);
  });

  it.each(['401', '302', '500'])('fails when the new deployment answers %s', async (httpCode) => {
    expect((await probe({ httpCode })).code).toBe(1);
  });

  it.each([
    ['no answer', ''],
    ['an answer without a token', '{}'],
  ])('fails when GitHub gives %s to the token request', async (_name, tokenBody) => {
    const { code, calls } = await probe({ tokenBody });
    expect(code).not.toBe(0);
    expect(calls).toHaveLength(1);
  });

  it.each([
    'https://attacker.vercel.app',
    'https://erikunha-abc123-erikunha-projects.vercel.app.example.test',
    'https://example.test/erikunha-abc-erikunha-projects.vercel.app',
  ])('asks for no token when the deployment address is %s', async (url) => {
    const { code, calls } = await probe({ url });
    expect(code).toBe(1);
    expect(calls).toEqual([]);
  });

  it('is in the only job that may ask GitHub for an identity token', () => {
    const jobs = Object.entries(workflow.jobs).filter(([, job]) => job.permissions?.['id-token']);
    expect(jobs.map(([name]) => name)).toEqual(['smoke']);
  });
});
