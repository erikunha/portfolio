import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { inheritedEnvWithIsolatedGit } from '@/__tests__/helpers/hermetic-git';
import { unclassifiedFiles } from '../gates/check-detect-changes-paths.ts';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;
const GATE_ERROR_EXIT = 2;
const EMPTY_BLOB = 'e69de29bb2d1d6434b8b29ae775ad8c2e48c5391';
const gate = resolve(process.cwd(), 'scripts/gates/check-detect-changes-paths.ts');

let scratch: string;
let index: string;

const env = () => inheritedEnvWithIsolatedGit({ GIT_INDEX_FILE: index });

const track = (file: string) =>
  execFileSync('git', ['update-index', '--add', '--cacheinfo', `100644,${EMPTY_BLOB},${file}`], {
    env: env(),
  });

const runGate = () => spawnSync(process.execPath, [gate], { encoding: 'utf8', env: env() });

describe('the gate over every tracked file', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  beforeEach(() => {
    scratch = mkdtempSync(join(tmpdir(), 'dc-gate-'));
    index = join(scratch, 'index');
    const repositoryIndex = execFileSync(
      'git',
      ['rev-parse', '--path-format=absolute', '--git-path', 'index'],
      { encoding: 'utf8' },
    ).trim();
    copyFileSync(repositoryIndex, index);
  });
  afterEach(() => rmSync(scratch, { recursive: true, force: true }));

  it('passes on the tracked files as they are', () => {
    const run = runGate();
    expect(run.stderr).toBe('');
    expect(run.status).toBe(0);
  });

  it('refuses a new top-level folder with one file, naming it and what to do', () => {
    track('brand-new-folder/file.ts');
    const run = runGate();
    expect(run.status).toBe(GATE_ERROR_EXIT);
    expect(run.stderr).toContain('brand-new-folder/file.ts');
    expect(run.stderr).toContain('scripts/ci/detect-changes-paths.ts');
    expect(run.stderr).toContain('NO_JOB_PATTERNS');
  });

  it.each([
    'docs/diagram.tsx',
    'docs.md/file.ts',
    'nested/docs/note.md',
    '__tests__/fixtures/payload.bin',
    '.claude/hooks/run.sh',
    '.agents/skills/semgrep/run.py',
    '.husky/post-merge',
    '.github/new-config.yml',
  ])('refuses %s, a new kind of file beside known ones', (file) => {
    expect(unclassifiedFiles([file])).toEqual([file]);
  });
});
