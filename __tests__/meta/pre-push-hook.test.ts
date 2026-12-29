import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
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
const DELETION = `(delete) ${ZERO_SHA} refs/heads/feat/old ${REMOTE_SHA}`;
const NEW_BRANCH = 'refs/heads/feat/new';
const MAIN = 'refs/remotes/origin/main';

let repo = '';
let log = '';
let base = '';
let upstream = '';
let clean = '';
let bad = '';

function git(...args: string[]) {
  return execFileSync('git', args, { cwd: repo, env: hermeticEnv(), encoding: 'utf8' }).trim();
}

function commit(content: string) {
  writeFileSync(join(repo, 'change.txt'), content);
  git('add', 'change.txt');
  git('commit', '-q', '-m', 'chore(test): change', '--no-verify');
  return git('rev-parse', 'HEAD');
}

beforeAll(() => {
  repo = mkdtempSync(join(tmpdir(), 'pre-push-hook-'));
  log = join(repo, 'pnpm.log');
  writeFileSync(join(repo, 'pnpm'), '#!/bin/sh\necho "$*" >> pnpm.log\n');
  chmodSync(join(repo, 'pnpm'), EXECUTABLE_MODE);
  git('init', '-q', '-b', 'feat/x');
  git('config', 'user.email', 't@example.com');
  git('config', 'user.name', 't');
  base = commit('existing \n');
  clean = commit('existing \nclean\n');
  bad = commit('existing \nclean\npushed \n');
  commit('fixed\n');
  upstream = git('commit-tree', 'HEAD^{tree}', '-p', base, '-m', 'main fixes existing whitespace');
  git('update-ref', MAIN, upstream);
  writeFileSync(join(repo, 'change.txt'), 'dirty \n');
}, SUBPROCESS_TEST_TIMEOUT_MS);

afterAll(() => rmSync(repo, { recursive: true, force: true }));

function push(stdin: string) {
  rmSync(log, { force: true });
  const result = spawnSync('sh', ['-e', HOOK_PATH], {
    cwd: repo,
    input: stdin,
    encoding: 'utf8',
    env: hermeticEnv({ PATH: `${repo}${delimiter}${process.env.PATH}` }),
  });
  return { status: result.status, output: result.stdout + result.stderr, ranPnpm: existsSync(log) };
}

function update(local: string, remote: string, ref = 'refs/heads/feat/x') {
  return `${ref} ${local} ${ref} ${remote}\n`;
}

describe('.husky/pre-push', () => {
  it(
    'accepts a clean pushed range with a dirty checkout and skips pnpm',
    () => {
      const run = push(update(clean, base));
      expect(run.status).toBe(0);
      expect(run.ranPnpm).toBe(false);
    },
    SUBPROCESS_TEST_TIMEOUT_MS,
  );

  it(
    'rejects whitespace in the second update after a clean range and a deletion',
    () => {
      const run = push(`${update(clean, base)}${DELETION}\n${update(bad, clean, NEW_BRANCH)}`);
      expect(run.status).toBe(1);
      expect(run.output).toContain('change.txt:3: trailing whitespace');
      expect(run.output).not.toContain('change.txt:1: trailing whitespace');
    },
    SUBPROCESS_TEST_TIMEOUT_MS,
  );

  it(
    'accepts a new branch when only origin/main fixed existing whitespace',
    () => {
      const run = push(update(clean, ZERO_SHA, NEW_BRANCH));
      expect(run.status).toBe(0);
      expect(run.ranPnpm).toBe(false);
    },
    SUBPROCESS_TEST_TIMEOUT_MS,
  );

  it(
    'checks a new branch from its merge base with origin/main',
    () => {
      const run = push(update(bad, ZERO_SHA, NEW_BRANCH));
      expect(run.status).toBe(1);
      expect(run.output).toContain('change.txt:3: trailing whitespace');
      expect(run.output).not.toContain('change.txt:1: trailing whitespace');
    },
    SUBPROCESS_TEST_TIMEOUT_MS,
  );

  it(
    'rejects a new branch when origin/main is missing',
    () => {
      git('update-ref', '-d', MAIN);
      try {
        const run = push(update(clean, ZERO_SHA, NEW_BRANCH));
        expect(run.status).toBe(1);
        expect(run.output).toContain('origin/main');
      } finally {
        git('update-ref', MAIN, upstream);
      }
    },
    SUBPROCESS_TEST_TIMEOUT_MS,
  );

  it(
    'rejects an existing ref when its remote commit is missing',
    () => {
      const run = push(update(clean, REMOTE_SHA));
      expect(run.status).toBe(1);
      expect(run.output).toContain(REMOTE_SHA);
    },
    SUBPROCESS_TEST_TIMEOUT_MS,
  );

  it(
    'refuses a push to main before running anything',
    () => {
      const run = push(`refs/heads/feat/x ${LOCAL_SHA} refs/heads/main ${REMOTE_SHA}\n`);
      expect(run.status).not.toBe(0);
      expect(run.ranPnpm).toBe(false);
    },
    SUBPROCESS_TEST_TIMEOUT_MS,
  );

  it(
    'runs nothing on a deletion-only push',
    () => {
      const run = push(`${DELETION}\n`);
      expect(run.status).toBe(0);
      expect(run.ranPnpm).toBe(false);
    },
    SUBPROCESS_TEST_TIMEOUT_MS,
  );
});
