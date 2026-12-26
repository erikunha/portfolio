import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { inheritedEnvWithIsolatedGit } from '@/__tests__/helpers/hermetic-git';
import { aiEvalHash, aiEvalInputFiles } from '../ci/ai-eval-hash.ts';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;
const TEST_FILE = /(?:^|\/)(?:__tests__|testing)\/|\.(?:test|spec|e2e)\.tsx?$/;

const BASE = {
  'evals/ask/runner.ts':
    "import '@/features/ask/server/model';\nimport '@/features/ask/ui/InteractiveShell/useAskStream.client';\n",
  'features/ask/server/model.ts': 'export const MODEL = "a";\n',
  'features/ask/server/model.test.ts': 'test("a", () => {});\n',
  'features/ask/server/__tests__/fixture.ts': 'export const FIXTURE = 1;\n',
  'features/ask/ui/InteractiveShell/useAskStream.client.ts': 'export {};\n',
  'features/ask/ui/InteractiveShell/Shell.test.tsx': 'test("a", () => {});\n',
  'features/ask/ui/InteractiveShell/Shell.e2e.ts': 'test("a", () => {});\n',
  'features/ask/testing/ask-route.ts': 'export const HELPER = 1;\n',
  'scripts/eval/settings.test.ts': 'test("a", () => {});\n',
  'scripts/eval/__tests__/fixture.ts': 'export const FIXTURE = 1;\n',
  'scripts/eval/testing/helper.ts': 'export const HELPER = 1;\n',
};

function inRepository(
  body: (change: (path: string, text: string) => void, hash: () => string) => void,
) {
  const dir = mkdtempSync(join(tmpdir(), 'ai-eval-hash-tests-'));
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: dir, env: inheritedEnvWithIsolatedGit() });
  const change = (path: string, text: string) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
    git('add', path);
  };
  try {
    git('init', '-b', 'main');
    for (const [path, text] of Object.entries(BASE)) change(path, text);
    body(change, () => aiEvalHash({ root: dir }).hash);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

describe('the eval hash ignores test files, which cannot change model output', {
  timeout: SUBPROCESS_TEST_TIMEOUT_MS,
}, () => {
  it.each([
    'features/ask/server/model.test.ts',
    'features/ask/server/__tests__/fixture.ts',
    'features/ask/ui/InteractiveShell/Shell.test.tsx',
    'features/ask/ui/InteractiveShell/Shell.e2e.ts',
    'features/ask/testing/ask-route.ts',
    'features/ask/server/new-case.test.ts',
    'scripts/eval/settings.test.ts',
    'scripts/eval/__tests__/fixture.ts',
    'scripts/eval/testing/helper.ts',
    'scripts/eval/new-case.spec.ts',
    'scripts/eval/new-case.e2e.ts',
  ])('keeps the hash when only %s changes', (path) => {
    inRepository((change, hash) => {
      const before = hash();
      change(path, 'test("b", () => { expect(1).toBe(1); });\n');
      expect(hash()).toBe(before);
    });
  });

  it.each([
    'features/ask/server/model.ts',
    'features/ask/ui/InteractiveShell/useAskStream.client.ts',
  ])('still changes the hash when the source %s changes', (path) => {
    inRepository((change, hash) => {
      const before = hash();
      change(path, 'export const CHANGED = true;\n');
      expect(hash()).not.toBe(before);
    });
  });

  it('lists no test file among the inputs of the real repository', () => {
    const files = aiEvalInputFiles({ root: process.cwd() });
    expect(files.filter((file) => TEST_FILE.test(file))).toEqual([]);
    expect(files).toEqual(expect.arrayContaining(['features/ask/server/model.ts']));
  });
});
