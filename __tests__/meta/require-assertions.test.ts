import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EXPECT_OPTIONS } from '../../vitest.config';

const SUBPROCESS_TEST_TIMEOUT_MS = 120_000;
const repoRoot = process.cwd();
const vitestBin = join(repoRoot, 'node_modules/vitest/vitest.mjs');
const configPath = join(repoRoot, 'vitest.config.ts');
const EXPECTED_CASES = 8;

const FIXTURE = `import assert from 'node:assert';
import { describe, expect, expectTypeOf, it } from 'vitest';

function verify(value: number) {
  expect(value).toBe(1);
}

describe('fixture', () => {
  it('asserts directly', () => {
    expect(1).toBe(1);
  });

  it('asserts through a helper', () => {
    verify(1);
  });

  it('asserts inside a callback it awaits', async () => {
    await Promise.resolve(1).then((n) => expect(n).toBe(1));
  });

  it('never reaches its assertion', () => {
    const reached = [1, 2].length > 2;
    if (reached) expect(1).toBe(1);
  });

  it('only uses node assert', () => {
    assert.strictEqual(1, 1);
  });

  it('only checks a type', () => {
    expectTypeOf(1).toBeNumber();
  });

  it('declares that it needs an assertion and makes none', () => {
    expect.hasAssertions();
  });

  it.concurrent('asserts concurrently through its own context', async ({ expect: local }) => {
    local(1).toBe(1);
  });
});
`;

interface Outcome {
  status: string;
}

function runFixture(): Promise<Map<string, Outcome>> {
  const dir = mkdtempSync(join(tmpdir(), 'require-assertions-'));
  symlinkSync(join(repoRoot, 'node_modules'), join(dir, 'node_modules'));
  writeFileSync(join(dir, 'assertions.fixture.test.ts'), FIXTURE);
  writeFileSync(
    join(dir, 'vitest.fixture.config.ts'),
    `import { defineConfig } from 'vitest/config';
import { EXPECT_OPTIONS } from ${JSON.stringify(configPath)};
export default defineConfig({
  test: { include: ['*.fixture.test.ts'], environment: 'node', expect: EXPECT_OPTIONS },
});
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
      ],
      {
        cwd: dir,
        env: { ...process.env, GITHUB_ACTIONS: '' },
        stdio: ['ignore', 'ignore', 'pipe'],
      },
    );
    let stderr = '';
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.on('error', reject);
    child.on('close', () => {
      try {
        const report = JSON.parse(readFileSync(reportFile, 'utf8')) as {
          testResults: Array<{ assertionResults: Array<{ title: string; status: string }> }>;
        };
        resolve(
          new Map(
            report.testResults.flatMap((result) =>
              result.assertionResults.map((test): [string, Outcome] => [
                test.title,
                { status: test.status },
              ]),
            ),
          ),
        );
      } catch {
        reject(new Error(`the fixture run wrote no report: ${stderr}`));
      }
    });
  });
}

describe('the runtime assertion requirement', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it('is switched on for every project of the unit suite', () => {
    expect(EXPECT_OPTIONS.requireAssertions).toBe(true);
  });

  it('fails a test that makes no assertion at run time and passes every form that makes one', async () => {
    const outcomes = await runFixture();
    const statusOf = (title: string) => outcomes.get(title)?.status;

    expect(outcomes.size).toBe(EXPECTED_CASES);
    expect(statusOf('asserts directly')).toBe('passed');
    expect(statusOf('asserts through a helper')).toBe('passed');
    expect(statusOf('asserts inside a callback it awaits')).toBe('passed');
    expect(statusOf('asserts concurrently through its own context')).toBe('passed');
    expect(statusOf('never reaches its assertion')).toBe('failed');
    expect(statusOf('only uses node assert')).toBe('failed');
    expect(statusOf('only checks a type')).toBe('failed');
    expect(statusOf('declares that it needs an assertion and makes none')).toBe('failed');
  });
});
