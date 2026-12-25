import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { inheritedEnvWithIsolatedGit } from '@/__tests__/helpers/hermetic-git';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;
const runner = resolve(process.cwd(), 'scripts/ci/detect-changes.ts');

const EVERY_JOB = { ai: 'true', app: 'true', ui: 'true', contact: 'true' };
const NO_JOB = { ai: 'false', app: 'false', ui: 'false', contact: 'false' };

let repo: string;

const git = (...args: string[]) =>
  execFileSync('git', args, { cwd: repo, encoding: 'utf8', env: inheritedEnvWithIsolatedGit() });

const write = (file: string, body: string) => {
  mkdirSync(dirname(join(repo, file)), { recursive: true });
  writeFileSync(join(repo, file), body);
};

const commit = (): string => {
  git('add', '-A');
  git('commit', '-q', '--allow-empty', '-m', 'step');
  return git('rev-parse', 'HEAD').trim();
};

function categories(base: string, head: string): Record<string, string> {
  const out = join(repo, 'gh_output');
  writeFileSync(out, '');
  execFileSync('node', [runner], {
    cwd: repo,
    stdio: 'pipe',
    env: inheritedEnvWithIsolatedGit({
      EVENT_NAME: 'pull_request',
      BASE_SHA: base,
      HEAD_SHA: head,
      GITHUB_OUTPUT: out,
    }),
  });
  return Object.fromEntries(
    readFileSync(out, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => line.split('=') as [string, string]),
  );
}

function addedFiles(...files: string[]): Record<string, string> {
  const base = commit();
  for (const file of files) write(file, `${file}\n`);
  return categories(base, commit());
}

describe('detect-changes on paths no selector matches', {
  timeout: SUBPROCESS_TEST_TIMEOUT_MS,
}, () => {
  beforeEach(() => {
    repo = mkdtempSync(join(tmpdir(), 'dc-unknown-'));
    git('init', '-q', '-b', 'main');
    git('config', 'user.email', 't@t');
    git('config', 'user.name', 't');
  });
  afterEach(() => rmSync(repo, { recursive: true, force: true }));

  it.each([
    'brand-new-folder/file.ts',
    'brand-new.config.ts',
    'docs/diagram.tsx',
    '.claude/hooks/run.sh',
    '__tests__/fixtures/payload.bin',
    '.github/actions/new-action/action.yml',
  ])('selects every job for %s', (file) => {
    expect(addedFiles(file)).toEqual(EVERY_JOB);
  });

  it('selects every job when one unknown file sits beside known ones', () => {
    expect(addedFiles('docs/adr/note.md', 'brand-new-folder/file.ts')).toEqual(EVERY_JOB);
  });

  it('selects every job when an unknown file is deleted', () => {
    write('brand-new-folder/file.ts', 'x\n');
    const base = commit();
    rmSync(join(repo, 'brand-new-folder/file.ts'));
    expect(categories(base, commit())).toEqual(EVERY_JOB);
  });

  it('selects every job when an unknown file is renamed into the docs', () => {
    write('brand-new-folder/note.md', 'the same content on both sides of the rename\n');
    const base = commit();
    mkdirSync(join(repo, 'docs'));
    git('mv', 'brand-new-folder/note.md', 'docs/note.md');
    expect(categories(base, commit())).toEqual(EVERY_JOB);
  });

  it.each([
    'docs/adr/note.md',
    '__tests__/meta/rule.test.ts',
    '__tests__/fixtures/prompt.txt',
    '__tests__/meta/folders.json',
    '.agents/skills/new-skill/SKILL.md',
    '.claude/rules/new-rule.md',
  ])('selects no job for %s', (file) => {
    expect(addedFiles(file)).toEqual(NO_JOB);
  });

  it.each<[string, Partial<typeof EVERY_JOB>]>([
    ['scripts/ci/lighthouse-ci.ts', { app: 'true', ui: 'false' }],
    ['scripts/ci/lighthouse-part.ts', { app: 'true', ui: 'false' }],
    ['scripts/lib/is-main.ts', { app: 'true' }],
    ['scripts/lib/github-client.ts', { app: 'true', ui: 'true' }],
    ['__tests__/helpers/retired-claims.ts', { app: 'true' }],
    ['__tests__/helpers/deferred-sections.ts', { app: 'true' }],
    ['scripts/eval/tsconfig.eval.json', { ai: 'true' }],
    ['scripts/eval/empty-module.ts', { ai: 'true' }],
  ])('selects the job that reads %s', (file, expected) => {
    expect(addedFiles(file)).toMatchObject(expected);
  });
});
