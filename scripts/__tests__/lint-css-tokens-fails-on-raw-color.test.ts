import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runGate } from '@/__tests__/helpers/gate-command';
import { inheritedEnvWithIsolatedGit } from '@/__tests__/helpers/hermetic-git';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;

describe('the command lint:css-tokens runs', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  const TEXT_SOURCE = /\.(?:css|mdx?|json|[cm]?[jt]sx?)$/;

  it('exits 0 on a copy of this tree, and 1 once it holds a raw color', () => {
    const root = mkdtempSync(join(tmpdir(), 'css-tokens-'));
    const tracked = execFileSync('git', ['ls-files', '-z'], {
      env: inheritedEnvWithIsolatedGit(),
      encoding: 'utf8',
    });
    for (const file of tracked.split('\0')) {
      if (TEXT_SOURCE.test(file) && existsSync(file)) cpSync(file, join(root, file));
    }
    const check = () => runGate('lint:css-tokens', { cwd: root });
    const clean = check();
    writeFileSync(join(root, 'app/css/seeded.css'), '.seeded {\n  color: #ff0000;\n}\n');
    const seeded = check();
    rmSync(root, { recursive: true, force: true });

    expect(clean.status, clean.output).toBe(0);
    expect(seeded.output).toContain('app/css/seeded.css:2: #ff0000');
    expect(seeded.status).toBe(1);
  });
});
