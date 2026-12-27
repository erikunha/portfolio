import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { text } from 'node:stream/consumers';
import { beforeEach, describe, it, vi } from 'vitest';
import { SUITE_STEP_ID, VERIFY_STEPS } from '../ci/verify';

const REPO = join(import.meta.dirname, '../..');
const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;

function write(root: string, path: string, content: string): void {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), content);
}

const git = (root: string, ...args: string[]): string =>
  execFileSync(
    'git',
    ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'core.hooksPath=', ...args],
    { cwd: root, encoding: 'utf8' },
  ).trim();

function repository(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'failure-record-commands-'));
  git(root, 'init', '-q');
  for (const [path, content] of Object.entries({ 'a.test.ts': '', 'b.test.ts': '', ...files })) {
    write(root, path, content);
  }
  git(root, 'add', '-A');
  git(root, 'commit', '-qm', 'base');
  return root;
}

beforeEach(() => {
  vi.stubEnv('GIT_DIR', undefined);
  vi.stubEnv('GIT_WORK_TREE', undefined);
  vi.stubEnv('GIT_INDEX_FILE', undefined);
});

describe('the commands', { timeout: SUBPROCESS_TEST_TIMEOUT_MS, concurrent: true }, () => {
  const PNPM = `#!/bin/sh
fail() { echo " FAIL  |unit-node| a.test.ts > x"; exit 1; }
[ "$1" = "run" ] && shift
case "$1" in
  exec) shift 2; echo "$@" >> log; [ -f red ] && fail; exit 0 ;;
  ${SUITE_STEP_ID}) echo suite >> log; [ -f red ] && fail; exit 0 ;;
esac
grep -q "\\"$1\\":" package.json
`;

  function project(): string {
    const scripts = Object.fromEntries(VERIFY_STEPS.map(({ id }) => [id, 'true']));
    const root = repository({
      'package.json': JSON.stringify({ name: 'fixture', private: true, scripts }),
      '.gitignore': 'log\nred\nbin\nlock\n',
      'docs/policy-test-ledger.md': '',
    });
    write(root, 'bin/pnpm', PNPM);
    chmodSync(join(root, 'bin/pnpm'), 0o755);
    return root;
  }

  async function command(root: string, script: string, ...flags: string[]) {
    rmSync(join(root, 'log'), { force: true });
    const env = {
      ...process.env,
      HEAVY_LOCK_FILE: join(root, 'lock'),
      PATH: `${join(root, 'bin')}${delimiter}${process.env.PATH}`,
    };
    const child = spawn(
      process.execPath,
      ['--import', import.meta.resolve('tsx'), join(REPO, 'scripts/ci', script), ...flags],
      { cwd: root, env, stdio: ['ignore', 'pipe', 'inherit'] },
    );
    const [out, [code]] = await Promise.all([text(child.stdout), once(child, 'close')]);
    return { code, out, ran: readFileSync(join(root, 'log'), 'utf8').trim().split('\n') };
  }

  it.for(['verify.ts', 'verify-push.ts'])(
    '%s runs the failed file first, stops while it fails, and --fresh runs everything',
    async (script, { expect }) => {
      const root = project();
      write(root, 'red', '');
      expect((await command(root, script)).ran).toEqual(['suite']);
      const again = await command(root, script);
      expect(again.ran).toEqual(['run a.test.ts']);
      expect(again.code).toBe(1);
      expect(again.out).toContain('reused');
      expect(again.out).not.toContain('a static gate failed first');
      expect((await command(root, script, '--fresh')).out).not.toContain('reused');
      rmSync(join(root, 'red'));
      const fixed = await command(root, script);
      expect(fixed.ran).toEqual(['run a.test.ts', 'suite']);
      expect(fixed.code).toBe(0);
    },
  );
});
