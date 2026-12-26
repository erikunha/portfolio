import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import { gateCommand } from '../gates/manifest';

const SUBPROCESS_TEST_TIMEOUT_MS = 40_000;
const HTTP_OK = 200;
const EPHEMERAL_PORT = 0;
const LOOPBACK = '127.0.0.1';
const TITLE = 'Seeded advisory';
const NO_FINDINGS = { info: 0, low: 0, moderate: 0, high: 0, critical: 0 };

const BULK_ENDPOINT = '/advisories/bulk';
const FIRST_MAJOR_THAT_READS_PNPM_CONFIG = 11;
const LAUNCHER_DOWNLOAD = 'GET /pnpm';

type Severity = 'low' | 'moderate';

const bulkReport = (severity: Severity, requested: Record<string, string[]>) => {
  const [name = ''] = Object.keys(requested);
  return {
    [name]: [
      {
        id: 1,
        title: TITLE,
        severity,
        vulnerable_versions: '>=0.0.0',
        url: 'https://advisory.invalid/1',
      },
    ],
  };
};

const report = (severity: Severity) => ({
  actions: [],
  muted: [],
  advisories: {
    1: {
      id: 1,
      title: TITLE,
      module_name: 'seeded-package',
      severity,
      vulnerable_versions: '>=0.0.0',
      patched_versions: '<0.0.0',
      url: 'https://advisory.invalid/1',
      findings: [{ version: '1.0.0', paths: ['.>seeded-package'] }],
      cves: [],
      github_advisory_id: 'GHSA-seed-seed-seed',
    },
  },
  metadata: { vulnerabilities: { ...NO_FINDINGS, [severity]: 1 } },
});

function pinnedPnpm() {
  const version = execFileSync('pnpm', ['--version'], { encoding: 'utf8' }).trim();
  const readsPnpmConfig = Number(version.split('.')[0]) >= FIRST_MAJOR_THAT_READS_PNPM_CONFIG;
  return { version, variable: readsPnpmConfig ? 'pnpm_config_registry' : 'npm_config_registry' };
}

function redirectProblem(requests: string[], version: string, variable: string): string {
  if (requests.includes(LAUNCHER_DOWNLOAD)) {
    return `The pnpm on PATH is a launcher that downloads pnpm ${version} through ${variable}. Make pnpm ${version} itself the pnpm on PATH: npm install --global pnpm@${version}`;
  }
  return `pnpm ${version} did not send its audit to the seeded registry through ${variable}. Set in pinnedPnpm() the registry variable that this pnpm reads`;
}

async function audit(severity: Severity) {
  const requests: string[] = [];
  const registry = createServer((request, response) => {
    requests.push(`${request.method} ${request.url}`);
    const body: Buffer[] = [];
    request.on('data', (chunk: Buffer) => body.push(chunk));
    request.on('end', () => {
      const answer = request.url?.endsWith(BULK_ENDPOINT)
        ? bulkReport(severity, JSON.parse(Buffer.concat(body).toString()))
        : report(severity);
      response.writeHead(HTTP_OK, { 'content-type': 'application/json' });
      response.end(JSON.stringify(answer));
    });
  }).listen(EPHEMERAL_PORT, LOOPBACK);
  await once(registry, 'listening');
  const { port } = registry.address() as AddressInfo;
  const [file = '', ...args] = gateCommand('audit').split(' ');
  const { version, variable } = pinnedPnpm();
  const child = spawn(file, args, {
    env: { ...process.env, [variable]: `http://${LOOPBACK}:${port}/` },
  });
  const chunks: string[] = [];
  const collect = (chunk: Buffer) => chunks.push(chunk.toString());
  child.stdout.on('data', collect);
  child.stderr.on('data', collect);
  const [status] = (await once(child, 'close')) as [number | null];
  registry.close();
  const problem = redirectProblem(requests, version, variable);
  return { status, output: chunks.join(''), requests, problem };
}

describe('the audit gate', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it('fails on a moderate advisory the registry reports', async () => {
    const { status, output, requests, problem } = await audit('moderate');

    expect(requests, problem).toEqual([expect.stringMatching(/^POST \/-\/npm\/v1\/security\//)]);
    expect(output).toContain(TITLE);
    expect(status).toBe(1);
  });

  it('passes when the registry reports nothing at or above moderate', async () => {
    const { status, output } = await audit('low');

    expect(status, output).toBe(0);
  });
});
