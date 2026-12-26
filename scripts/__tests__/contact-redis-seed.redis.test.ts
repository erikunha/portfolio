import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { gateEnv, gateLine } from '@/__tests__/helpers/gate-command';

const SUBPROCESS_TEST_TIMEOUT_MS = 40_000;

const ROOT = process.cwd();
const SCRIPT_OWNER = join(ROOT, 'features', 'contact', 'server', 'outbox.ts');
const DETECTOR = 'features/contact/server/outbox.redis.test.ts';
const GATE_CONFIG = 'vitest.redis.config.ts';
const CAP_GUARD = "if redis.call('ZCARD', KEYS[1]) >= cap then";

const seededConfig = `
import base from ${JSON.stringify(join(ROOT, GATE_CONFIG))};

export default {
  ...base,
  root: ${JSON.stringify(ROOT)},
  plugins: [{
    name: 'seeded-break',
    enforce: 'pre',
    transform(code, id) {
      if (id !== ${JSON.stringify(SCRIPT_OWNER)}) return undefined;
      const broken = code.replace(${JSON.stringify(CAP_GUARD)}, 'if false then');
      if (broken === code) throw new Error('the cap guard to seed is gone from the script');
      return broken;
    },
  }],
};
`;

interface Report {
  testResults: { assertionResults: { status: string; title: string }[] }[];
}

async function runDetector(): Promise<{ status: number | null; failed: string[] }> {
  const dir = mkdtempSync(join(tmpdir(), 'contact-redis-seed-'));
  const config = join(dir, 'vitest.config.mjs');
  const report = join(dir, 'report.json');
  writeFileSync(config, seededConfig);
  const line = gateLine('contact-redis');
  if (!line.includes(GATE_CONFIG)) throw new Error(`${line} no longer reads ${GATE_CONFIG}`);
  const child = spawn(
    [line.replace(GATE_CONFIG, config), '--reporter=json', `--outputFile=${report}`, DETECTOR].join(
      ' ',
    ),
    { shell: true, cwd: ROOT, env: gateEnv({}), stdio: 'ignore' },
  );
  const [status] = (await once(child, 'close')) as [number | null];
  const { testResults } = JSON.parse(readFileSync(report, 'utf8')) as Report;
  rmSync(dir, { recursive: true });
  const failed = testResults
    .flatMap((file) => file.assertionResults)
    .filter((result) => result.status === 'failed')
    .map((result) => result.title);
  return { status, failed };
}

describe('the contact Redis gate', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it('fails when the admission script loses its cap', async () => {
    const { status, failed } = await runDetector();

    expect(status).toBe(1);
    expect(failed).toContain(
      'admits exactly one of twenty parallel new ids when one slot is left, leaving 200 pending with one counter each',
    );
  });
});
