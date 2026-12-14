import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { parse } from 'yaml';

// behavioral-test-allow: the step's shell script lives in smoke.yml and is executed below against a local server
const SUBPROCESS_TEST_TIMEOUT_MS = 30_000;

const WORKFLOW = readFileSync(join(process.cwd(), '.github', 'workflows', 'smoke.yml'), 'utf8');
const STEP_NAME = 'Unknown paths answer a 404 with the 404 title, one noindex tag and no canonical';

const workflow = parse(WORKFLOW) as {
  jobs: { smoke: { steps: { name?: string; run?: string }[] } };
};
const script = workflow.jobs.smoke.steps.find((step) => step.name === STEP_NAME)?.run ?? '';

const TITLE = '<title>404 · erikunha.dev</title>';
const NOINDEX = '<meta name="robots" content="noindex"/>';
const GOOD = `<html><head>${NOINDEX}</head><body>${TITLE}</body></html>`;

let server: Server | undefined;

afterEach(() => {
  server?.close();
  server = undefined;
});

async function runAgainst(status: number, body: string) {
  const listening = createServer((_request, response) => {
    response.writeHead(status, { 'content-type': 'text/html' });
    response.end(body);
  });
  server = listening;
  await new Promise<void>((resolve) => listening.listen(0, '127.0.0.1', resolve));
  const { port } = listening.address() as AddressInfo;
  return new Promise<{ code: number | null; output: string }>((resolve) => {
    const child = spawn('bash', ['-e', '-o', 'pipefail', '-c', script], {
      env: { ...process.env, CANONICAL_HOST: `http://127.0.0.1:${port}`, GITHUB_RUN_ID: '1' },
    });
    let output = '';
    child.stdout.on('data', (chunk) => {
      output += chunk;
    });
    child.stderr.on('data', (chunk) => {
      output += chunk;
    });
    child.on('close', (code) => resolve({ code, output }));
  });
}

describe('smoke.yml not-found step', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it('finds the step', () => {
    expect(script).not.toBe('');
  });

  it('passes for a 404 with the 404 title, one noindex tag and no canonical', async () => {
    const result = await runAgainst(404, GOOD);
    expect(result.output).toContain('status 404, robots tags 1');
    expect(result.code).toBe(0);
  });

  it.each([
    ['a 200 status', 200, GOOD, 'expected 404'],
    ['the homepage title', 404, GOOD.replace(TITLE, '<title>Erik Cunha</title>'), '404 title'],
    ['a canonical link', 404, `${GOOD}<link rel="canonical" href="https://x.test"/>`, 'canonical'],
    ['two noindex tags', 404, GOOD.replace(NOINDEX, NOINDEX + NOINDEX), 'exactly one noindex'],
    ['no robots tag', 404, GOOD.replace(NOINDEX, ''), 'exactly one noindex'],
  ])('fails for %s', async (_name, status, body, message) => {
    const result = await runAgainst(status, body);
    expect(result.output).toContain(message);
    expect(result.code).toBe(1);
  });
});
