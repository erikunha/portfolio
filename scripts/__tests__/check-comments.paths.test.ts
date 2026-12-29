import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { runGate } from '@/__tests__/helpers/gate-command';
import { inheritedEnvWithIsolatedGit } from '@/__tests__/helpers/hermetic-git';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;

it(
  'reports the exact tracked source when a leading space distinguishes two paths',
  () => {
    const root = mkdtempSync(join(tmpdir(), 'comment-gate-paths-'));
    try {
      const env = inheritedEnvWithIsolatedGit();
      execFileSync('git', ['init', '-q'], { cwd: root, env });
      writeFileSync(join(root, ' a.ts'), 'export const a = 1; // the answer\n');
      writeFileSync(join(root, 'a.ts'), 'export const a = 1;\n');
      execFileSync('git', ['add', '--', ' a.ts', 'a.ts'], { cwd: root, env });

      const result = runGate('check:comments', { cwd: root });
      expect(result.status, result.output).toBe(1);
      expect(result.output.split('\n')).toContain(' a.ts:1 // the answer');
    } finally {
      rmSync(root, { recursive: true });
    }
  },
  SUBPROCESS_TEST_TIMEOUT_MS,
);
