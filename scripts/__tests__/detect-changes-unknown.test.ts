import { execFile } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, it } from 'vitest';
import { inheritedEnvWithIsolatedGit } from '@/__tests__/helpers/hermetic-git';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;
const runner = resolve(process.cwd(), 'scripts/ci/detect-changes.ts');

const EVERY_JOB = { ai: 'true', app: 'true', ui: 'true', contact: 'true' };
const NO_JOB = { ai: 'false', app: 'false', ui: 'false', contact: 'false' };

const run = promisify(execFile);

let sandbox = '';
let seed = '';

const git = async (repo: string, ...args: string[]): Promise<string> =>
  (await run('git', args, { cwd: repo, env: inheritedEnvWithIsolatedGit() })).stdout;

const write = (repo: string, file: string, body: string) => {
  mkdirSync(dirname(join(repo, file)), { recursive: true });
  writeFileSync(join(repo, file), body);
};

const head = async (repo: string): Promise<string> => (await git(repo, 'rev-parse', 'HEAD')).trim();

const commit = async (repo: string): Promise<string> => {
  await git(repo, 'add', '-A');
  await git(repo, 'commit', '-q', '--allow-empty', '-m', 'step');
  return head(repo);
};

let seedHead = '';

beforeAll(async () => {
  sandbox = mkdtempSync(join(tmpdir(), 'dc-unknown-'));
  seed = join(sandbox, 'seed');
  mkdirSync(seed);
  await git(seed, 'init', '-q', '-b', 'main');
  await git(seed, 'config', 'user.email', 't@t');
  await git(seed, 'config', 'user.name', 't');
  seedHead = await commit(seed);
});

afterAll(() => rmSync(sandbox, { recursive: true, force: true }));

const freshRepo = (): string => {
  const repo = mkdtempSync(join(sandbox, 'repo-'));
  cpSync(seed, repo, { recursive: true });
  return repo;
};

async function categories(
  repo: string,
  base: string,
  headSha: string,
): Promise<Record<string, string>> {
  const out = join(repo, 'gh_output');
  writeFileSync(out, '');
  await run('node', [runner], {
    cwd: repo,
    env: inheritedEnvWithIsolatedGit({
      EVENT_NAME: 'pull_request',
      BASE_SHA: base,
      HEAD_SHA: headSha,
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

async function addedFiles(...files: string[]): Promise<Record<string, string>> {
  const repo = freshRepo();
  for (const file of files) write(repo, file, `${file}\n`);
  return categories(repo, seedHead, await commit(repo));
}

describe('detect-changes on paths no selector matches', {
  concurrent: true,
  timeout: SUBPROCESS_TEST_TIMEOUT_MS,
}, () => {
  it.for([
    'brand-new-folder/file.ts',
    'brand-new.config.ts',
    'docs/diagram.tsx',
    'docs/diagram.svg',
    'docs/figures/nested/diagram.svg',
    'docs/figures/diagram.ts',
    'docs/figures/Diagram.svg',
    'docs/figures/diagram_name.svg',
    'docs/figures/diagram--name.svg',
    'docs/figures/diagram.svg.ts',
    '.claude/hooks/run.sh',
    '__tests__/fixtures/payload.bin',
    '.github/actions/new-action/action.yml',
  ])('selects every job for %s', async (file, { expect }) => {
    expect(await addedFiles(file)).toEqual(EVERY_JOB);
  });

  it('selects every job when one unknown file sits beside known ones', async ({ expect }) => {
    expect(await addedFiles('docs/adr/note.md', 'brand-new-folder/file.ts')).toEqual(EVERY_JOB);
  });

  it('selects every job when an unknown file is deleted', async ({ expect }) => {
    const repo = freshRepo();
    write(repo, 'brand-new-folder/file.ts', 'x\n');
    const base = await commit(repo);
    rmSync(join(repo, 'brand-new-folder/file.ts'));
    expect(await categories(repo, base, await commit(repo))).toEqual(EVERY_JOB);
  });

  it('selects every job when an unknown file is renamed into the docs', async ({ expect }) => {
    const repo = freshRepo();
    write(repo, 'brand-new-folder/note.md', 'the same content on both sides of the rename\n');
    const base = await commit(repo);
    mkdirSync(join(repo, 'docs'));
    await git(repo, 'mv', 'brand-new-folder/note.md', 'docs/note.md');
    expect(await categories(repo, base, await commit(repo))).toEqual(EVERY_JOB);
  });

  it.for([
    'docs/adr/note.md',
    'docs/figures/ask-budget.svg',
    '__tests__/meta/rule.test.ts',
    '__tests__/fixtures/prompt.txt',
    '__tests__/meta/folders.json',
    '.agents/skills/new-skill/SKILL.md',
    '.claude/rules/new-rule.md',
  ])('selects no job for %s', async (file, { expect }) => {
    expect(await addedFiles(file)).toEqual(NO_JOB);
  });

  it.for<[string, Partial<typeof EVERY_JOB>]>([
    ['scripts/ci/lighthouse-ci.ts', { app: 'true', ui: 'false' }],
    ['scripts/ci/lighthouse-part.ts', { app: 'true', ui: 'false' }],
    ['scripts/lib/is-main.ts', { app: 'true' }],
    ['scripts/lib/github-client.ts', { app: 'true', ui: 'true' }],
    ['__tests__/helpers/retired-claims.ts', { app: 'true' }],
    ['__tests__/helpers/deferred-sections.ts', { app: 'true' }],
    ['scripts/eval/tsconfig.eval.json', { ai: 'true' }],
    ['scripts/eval/empty-module.ts', { ai: 'true' }],
  ])('selects the job that reads %s', async ([file, expected], { expect }) => {
    expect(await addedFiles(file)).toMatchObject(expected);
  });
});
