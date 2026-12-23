import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hermeticEnv } from '../helpers/hermetic-git';

const HOOK_PATH = join(import.meta.dirname, '..', '..', '.husky', 'pre-push');
const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;
const EXECUTABLE_MODE = 0o755;
const ZERO_SHA = '0'.repeat(40);
const LOCAL_SHA = 'a'.repeat(40);
const REMOTE_SHA = 'b'.repeat(40);
const BRANCH_LINE = `refs/heads/feat/x ${LOCAL_SHA} refs/heads/feat/x ${REMOTE_SHA}`;
const TAG_LINE = `refs/tags/v1 ${LOCAL_SHA} refs/tags/v1 ${ZERO_SHA}`;

let repo = '';
let log = '';

beforeAll(() => {
  repo = mkdtempSync(join(tmpdir(), 'pre-push-hook-'));
  log = join(repo, 'pnpm.log');
  const stub = `#!/bin/sh\necho "args $*" >> "${log}"\n[ "$1" = verify:push ] && cat >> "${log}"\nexit "\${STUB_EXIT:-0}"\n`;
  writeFileSync(join(repo, 'pnpm'), stub);
  chmodSync(join(repo, 'pnpm'), EXECUTABLE_MODE);
  execFileSync('git', ['init', '-q', '-b', 'feat/x'], { cwd: repo, env: hermeticEnv() });
  execFileSync(
    'git',
    [
      '-c',
      'user.email=t@example.com',
      '-c',
      'user.name=t',
      'commit',
      '-q',
      '--allow-empty',
      '-m',
      'chore(test): one',
      '--no-verify',
    ],
    { cwd: repo, env: hermeticEnv() },
  );
});

afterAll(() => rmSync(repo, { recursive: true, force: true }));

function push(stdin: string, extra: Record<string, string> = {}) {
  rmSync(log, { force: true });
  const result = spawnSync('sh', ['-e', HOOK_PATH], {
    cwd: repo,
    input: stdin,
    encoding: 'utf8',
    env: hermeticEnv({ ...extra, PATH: `${repo}${delimiter}${process.env.PATH}` }),
  });
  return { status: result.status, calls: existsSync(log) ? readFileSync(log, 'utf8') : '' };
}

describe('.husky/pre-push', () => {
  it(
    'hands every pushed ref line to the selector',
    () => {
      const run = push(`${BRANCH_LINE}\n${TAG_LINE}\n`);
      expect(run.status).toBe(0);
      expect(run.calls).toBe(`args verify:push --stdin\n${BRANCH_LINE}\n${TAG_LINE}\n`);
    },
    SUBPROCESS_TEST_TIMEOUT_MS,
  );

  it(
    'fails the push when the selected run fails',
    () => {
      const run = push(`${BRANCH_LINE}\n`, { STUB_EXIT: '1' });
      expect(run.status).not.toBe(0);
    },
    SUBPROCESS_TEST_TIMEOUT_MS,
  );

  it(
    'refuses a push to main before running anything',
    () => {
      const run = push(`refs/heads/feat/x ${LOCAL_SHA} refs/heads/main ${REMOTE_SHA}\n`);
      expect(run.status).not.toBe(0);
      expect(run.calls).toBe('');
    },
    SUBPROCESS_TEST_TIMEOUT_MS,
  );

  it(
    'runs nothing on a deletion-only push',
    () => {
      const run = push(`(delete) ${ZERO_SHA} refs/heads/feat/old ${REMOTE_SHA}\n`);
      expect(run.status).toBe(0);
      expect(run.calls).toBe('');
    },
    SUBPROCESS_TEST_TIMEOUT_MS,
  );
});
