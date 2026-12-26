import { spawn } from 'node:child_process';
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

const report = (severity: 'low' | 'moderate') => ({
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

async function audit(severity: 'low' | 'moderate') {
  const requests: string[] = [];
  const registry = createServer((request, response) => {
    requests.push(`${request.method} ${request.url}`);
    request.resume().on('end', () => {
      response.writeHead(HTTP_OK, { 'content-type': 'application/json' });
      response.end(JSON.stringify(report(severity)));
    });
  }).listen(EPHEMERAL_PORT, LOOPBACK);
  await once(registry, 'listening');
  const { port } = registry.address() as AddressInfo;
  const [file = '', ...args] = gateCommand('audit').split(' ');
  const child = spawn(file, args, {
    env: { ...process.env, npm_config_registry: `http://${LOOPBACK}:${port}/` },
  });
  const chunks: string[] = [];
  const collect = (chunk: Buffer) => chunks.push(chunk.toString());
  child.stdout.on('data', collect);
  child.stderr.on('data', collect);
  const [status] = (await once(child, 'close')) as [number | null];
  registry.close();
  return { status, output: chunks.join(''), requests };
}

describe('the audit gate', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it('fails on a moderate advisory the registry reports', async () => {
    const { status, output, requests } = await audit('moderate');

    expect(requests).toEqual([expect.stringMatching(/^POST \/-\/npm\/v1\/security\//)]);
    expect(output).toContain(TITLE);
    expect(status).toBe(1);
  });

  it('passes when the registry reports nothing at or above moderate', async () => {
    const { status } = await audit('low');

    expect(status).toBe(0);
  });
});
