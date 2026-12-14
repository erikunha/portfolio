import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SUBPROCESS_TEST_TIMEOUT_MS = 120_000;
const SEEDS = [417, 2027] as const;
const LEAKED_VARIABLE = 'LEAK_GUARD_FIXTURE_VARIABLE';

const repoRoot = process.cwd();
const vitestBin = join(repoRoot, 'node_modules/vitest/vitest.mjs');
const guardModule = join(repoRoot, 'tests/mocks/leak-guard');

const FIXTURE = `import { describe, expect, it, vi } from 'vitest';
import { guardAmbientState } from ${JSON.stringify(guardModule)};

guardAmbientState();

describe('fixture', () => {
  it('contaminates the environment and the fetch global and cleans nothing', () => {
    process.env.${LEAKED_VARIABLE} = 'leaked';
    vi.stubGlobal('fetch', vi.fn());
    expect(process.env.${LEAKED_VARIABLE}).toBe('leaked');
  });

  it('restores everything it touches', () => {
    vi.stubEnv('${LEAKED_VARIABLE}_CLEAN', 'set');
    expect(process.env.${LEAKED_VARIABLE}_CLEAN).toBe('set');
    vi.unstubAllEnvs();
  });

  it('starts from a clean environment and the real fetch', () => {
    expect(process.env.${LEAKED_VARIABLE}).toBeUndefined();
    expect(vi.isMockFunction(fetch)).toBe(false);
  });
});
`;

const STUB_FIXTURE = `import { describe, expect, it, vi } from 'vitest';
import { guardAmbientState } from ${JSON.stringify(guardModule)};

guardAmbientState({ unstubEnvs: true });

describe('stub fixture', () => {
  it('stubs a variable and leaves the undoing to the unstubEnvs config', () => {
    vi.stubEnv('${LEAKED_VARIABLE}_STUBBED', 'set');
    expect(process.env.${LEAKED_VARIABLE}_STUBBED).toBe('set');
  });

  it('writes the environment directly and is still reported', () => {
    process.env.${LEAKED_VARIABLE}_DIRECT = 'leaked';
    expect(process.env.${LEAKED_VARIABLE}_DIRECT).toBe('leaked');
  });

  it('sees neither variable afterwards', () => {
    expect(process.env.${LEAKED_VARIABLE}_STUBBED).toBeUndefined();
    expect(process.env.${LEAKED_VARIABLE}_DIRECT).toBeUndefined();
  });
});
`;

interface Outcome {
  status: string;
  message: string;
}

function runFixture(seed: number): Promise<Map<string, Outcome>> {
  const dir = mkdtempSync(join(tmpdir(), 'leak-guard-'));
  symlinkSync(join(repoRoot, 'node_modules'), join(dir, 'node_modules'));
  writeFileSync(join(dir, 'leak.fixture.test.ts'), FIXTURE);
  writeFileSync(join(dir, 'stub.fixture.test.ts'), STUB_FIXTURE);
  writeFileSync(
    join(dir, 'vitest.fixture.config.ts'),
    `import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { include: ['*.fixture.test.ts'], environment: 'node', unstubEnvs: true } });
`,
  );
  const reportFile = join(dir, 'report.json');
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [
        vitestBin,
        'run',
        '--config',
        join(dir, 'vitest.fixture.config.ts'),
        '--root',
        dir,
        '--reporter=json',
        `--outputFile=${reportFile}`,
        '--sequence.shuffle',
        `--sequence.seed=${seed}`,
      ],
      { cwd: dir, env: { ...process.env, GITHUB_ACTIONS: '' }, stdio: ['ignore', 'pipe', 'pipe'] },
    );
    let stderr = '';
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.on('error', reject);
    child.on('close', () => {
      let text: string;
      try {
        text = readFileSync(reportFile, 'utf8');
      } catch {
        reject(new Error(`the fixture run wrote no report: ${stderr}`));
        return;
      }
      const report = JSON.parse(text) as {
        testResults: Array<{
          assertionResults: Array<{ title: string; status: string; failureMessages: string[] }>;
        }>;
      };
      const outcomes = new Map<string, Outcome>();
      for (const result of report.testResults) {
        for (const test of result.assertionResults) {
          outcomes.set(test.title, {
            status: test.status,
            message: test.failureMessages.join('\n'),
          });
        }
      }
      resolve(outcomes);
    });
  });
}

describe('guardAmbientState in a real run', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it.each(SEEDS)(
    'fails the contaminating test and keeps every other test clean with shuffle seed %i',
    async (seed) => {
      const outcomes = await runFixture(seed);

      const contaminator = outcomes.get(
        'contaminates the environment and the fetch global and cleans nothing',
      );
      expect(contaminator?.status).toBe('failed');
      expect(contaminator?.message).toContain(`process.env.${LEAKED_VARIABLE}`);
      expect(contaminator?.message).toContain('globalThis.fetch');
      expect(outcomes.get('restores everything it touches')?.status).toBe('passed');
      expect(outcomes.get('starts from a clean environment and the real fetch')?.status).toBe(
        'passed',
      );
    },
  );

  it.each(SEEDS)(
    'leaves a vi.stubEnv to the unstubEnvs config and still fails a direct write with shuffle seed %i',
    async (seed) => {
      const outcomes = await runFixture(seed);

      expect(
        outcomes.get('stubs a variable and leaves the undoing to the unstubEnvs config')?.status,
      ).toBe('passed');
      const direct = outcomes.get('writes the environment directly and is still reported');
      expect(direct?.status).toBe('failed');
      expect(direct?.message).toContain(`process.env.${LEAKED_VARIABLE}_DIRECT`);
      expect(outcomes.get('sees neither variable afterwards')?.status).toBe('passed');
    },
  );
});
