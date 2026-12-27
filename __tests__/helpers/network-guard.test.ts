import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';

const SUBPROCESS_TEST_TIMEOUT_MS = 120_000;

const repoRoot = process.cwd();
const vitestBin = join(repoRoot, 'node_modules/vitest/vitest.mjs');
const domSetupFile = join(repoRoot, 'tests/mocks/rtl-setup.ts');

const FIXTURE = `import { afterEach, describe, expect, it, vi } from 'vitest';

it('calls the real fetch and swallows the refusal', async () => {
  await fetch('https://direct.invalid/').catch(() => undefined);
});

it('calls a stubbed fetch', async () => {
  const stub = vi.fn(async () => new Response(null));
  vi.stubGlobal('fetch', stub);
  await fetch('https://stubbed.invalid/');
  expect(stub).toHaveBeenCalledOnce();
  vi.unstubAllGlobals();
});

describe('work that outlives its stub', () => {
  afterEach(async () => {
    vi.unstubAllGlobals();
    await fetch('https://late.invalid/').catch(() => undefined);
  });

  it('leaves a request for after the stubs are gone', () => {
    vi.stubGlobal('fetch', vi.fn());
  });
});
`;

interface Outcome {
  status: string;
  message: string;
}

interface Report {
  testResults: Array<{
    assertionResults: Array<{ title: string; status: string; failureMessages: string[] }>;
  }>;
}

async function runFixture(): Promise<Map<string, Outcome>> {
  const dir = mkdtempSync(join(tmpdir(), 'network-guard-'));
  symlinkSync(join(repoRoot, 'node_modules'), join(dir, 'node_modules'));
  writeFileSync(join(dir, 'network.fixture.test.ts'), FIXTURE);
  writeFileSync(
    join(dir, 'vitest.fixture.config.ts'),
    `import { defineConfig } from 'vitest/config';
export default defineConfig({
  server: { fs: { allow: ${JSON.stringify([repoRoot, dir])} } },
  test: {
    include: ['*.fixture.test.ts'],
    environment: 'jsdom',
    setupFiles: [${JSON.stringify(domSetupFile)}],
  },
});
`,
  );
  const reportFile = join(dir, 'report.json');
  const args = [
    vitestBin,
    'run',
    '--config',
    join(dir, 'vitest.fixture.config.ts'),
    '--root',
    dir,
    '--reporter=json',
    `--outputFile=${reportFile}`,
  ];
  const env = { ...process.env, GITHUB_ACTIONS: '' };
  await promisify(execFile)(process.execPath, args, { cwd: dir, env }).catch(() => undefined);
  const { testResults } = JSON.parse(readFileSync(reportFile, 'utf8')) as Report;
  rmSync(dir, { recursive: true, force: true });
  return new Map(
    testResults
      .flatMap((result) => result.assertionResults)
      .map(({ title, status, failureMessages }) => [
        title,
        { status, message: failureMessages.join('\n') },
      ]),
  );
}

describe('the DOM test setup in a real run', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it('fails each test that reaches the real fetch and no test that stubs it', async () => {
    const outcomes = await runFixture();

    const direct = outcomes.get('calls the real fetch and swallows the refusal');
    expect(direct?.status).toBe('failed');
    expect(direct?.message).toContain('https://direct.invalid/');
    expect(direct?.message).toContain('network.fixture.test.ts');
    expect(direct?.message).toContain('Stub fetch');
    expect(direct?.message).toContain('An earlier case of this file');
    expect(outcomes.get('calls a stubbed fetch')?.status).toBe('passed');
    const late = outcomes.get('leaves a request for after the stubs are gone');
    expect(late?.status).toBe('failed');
    expect(late?.message).toContain('https://late.invalid/');
  });
});
