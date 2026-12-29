import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hermeticEnv } from '../helpers/hermetic-git';

const HOOK = join(process.cwd(), '.husky/pre-commit');
const ENTRY = join(process.cwd(), 'scripts/ci/verify-staged.ts');
let cwd: string;
let env: NodeJS.ProcessEnv;
const git = (...args: string[]) => execFileSync('git', args, { cwd, env });
const write = (file: string, value: string) => writeFileSync(join(cwd, file), value);

function commit(fail = '') {
  return spawnSync('sh', ['-e', HOOK], {
    cwd,
    encoding: 'utf8',
    env: { ...env, FAIL: fail },
  });
}

describe('.husky/pre-commit', { timeout: 30_000 }, () => {
  beforeEach(() => {
    cwd = mkdtempSync(join(tmpdir(), 'staged-hook-'));
    env = hermeticEnv({
      PATH: `${cwd}${delimiter}${process.env.PATH}`,
      ENTRY,
      LOG: join(cwd, 'calls'),
      HEAVY_LOCK_FILE: join(cwd, 'test.lock'),
    });
    git('init', '-q');
    write('package.json', JSON.stringify({ type: 'module' }));
    git('add', 'package.json');
    for (const folder of ['scripts/ci', 'scripts/lib'])
      mkdirSync(join(cwd, folder), { recursive: true });
    for (const file of [
      'scripts/ci/staged-tests.ts',
      'scripts/lib/git.ts',
      'scripts/lib/machine-lock.ts',
      'scripts/lib/is-main.ts',
    ]) {
      copyFileSync(join(process.cwd(), file), join(cwd, file));
      git('add', file);
    }
    symlinkSync(join(process.cwd(), 'node_modules'), join(cwd, 'node_modules'));
    write(
      'pnpm',
      `#!/bin/sh
echo "$*" >> "$LOG"
if [ "$1" = "$FAIL" ]; then exit 1; fi
case "$1" in
verify:staged) exec node --import tsx "$ENTRY" ;;
check:staged|gitleaks:staged) exit 0 ;;
*) exit 2 ;;
esac
`,
    );
    chmodSync(join(cwd, 'pnpm'), 0o755);
    write(
      'value.test.ts',
      "import { it, expect } from 'vitest'; import { value } from './value'; it('matches', () => expect(value).toBe(1));",
    );
    write('value.ts', 'export const value = 1;');
    git('add', 'value.ts', 'value.test.ts');
  });
  afterEach(() => rmSync(cwd, { force: true, recursive: true }));

  it('lints, scans and tests the staged version even when the checkout fails', () => {
    write('value.ts', 'export const value = 2;');
    const result = commit();
    expect(result.stdout, result.stderr).toContain('test value.test.ts');
    expect(result.status).toBe(0);
    expect(readFileSync(join(cwd, 'calls'), 'utf8').trim().split('\n')).toEqual([
      'verify:staged',
      'check:staged',
      'gitleaks:staged',
    ]);
  });

  it('blocks a failing staged assertion even when the checkout passes', () => {
    write('value.ts', 'export const value = 2;');
    git('add', 'value.ts');
    write('value.ts', 'export const value = 1;');
    const result = commit();
    expect(result.stdout, result.stderr).toContain('test value.test.ts');
    expect(result.status).toBe(1);
  });

  it('runs the staged selector even when the working copy has a different entry point', () => {
    const selector = 'scripts/ci/staged-tests.ts';
    write(selector, "console.log('staged entry'); process.exitCode = 1;");
    git('add', selector);
    write(selector, "console.log('working copy');");
    const result = commit();
    expect(result.stdout, result.stderr).toContain('staged entry');
    expect(result.status).toBe(1);
  });

  it.each(['check:staged', 'gitleaks:staged'])('blocks before tests when %s fails', (step) => {
    const result = commit(step);
    expect(result.status).toBe(1);
    expect(result.stdout).not.toContain('test value.test.ts');
  });
});
