import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hermeticEnv } from '@/__tests__/helpers/hermetic-git';
import {
  classifyChange,
  fullReasonFor,
  parseRefUpdates,
  readerFiles,
  readerPattern,
  resolveRange,
  selectionFrom,
  summaryLines,
  uncommittedWarning,
} from '../lib/push-selection';

const ZERO_SHA = '0'.repeat(40);
const UNKNOWN_SHA = 'f'.repeat(40);
const SUBPROCESS_TEST_TIMEOUT_MS = 120_000;
const LEDGER_PATH = join(import.meta.dirname, '..', '..', 'docs', 'policy-test-ledger.md');
const ledger = readFileSync(LEDGER_PATH, 'utf8');

const modified = (path: string) => ({ status: 'M', path });

describe('classifyChange', () => {
  it.each([
    'lib/env.ts',
    'components/Module/Module.tsx',
    'content/hero.ts',
    'features/ask/server/model.ts',
    'scripts/gates/check-client-naming.ts',
    'instrumentation.ts',
    '__tests__/brand-assets.test.ts',
    'lib/log/log.structured.test.ts',
  ])('sends %s through the module graph', (path) => {
    expect(classifyChange(modified(path))).toEqual({ kind: 'module' });
  });

  it.each([
    'app/css/theme.css',
    'docs/07-workflows.md',
    'README.md',
    '.github/workflows/ci.yml',
    '.husky/pre-push',
    'public/robots.txt',
    'tests/e2e/home.spec.ts',
    'tests/visual/home.spec.ts-snapshots/home-chromium-linux.png',
  ])('leaves %s to the tests that read files', (path) => {
    expect(classifyChange(modified(path))).toEqual({ kind: 'read' });
  });

  it.each([
    'package.json',
    'pnpm-lock.yaml',
    'pnpm-workspace.yaml',
    '.npmrc',
    '.nvmrc',
    'tsconfig.json',
    'vitest.config.ts',
    'next.config.ts',
    'tests/mocks/rtl-setup.ts',
    'tests/global-tmpdir.ts',
    'tests/e2e/_helpers/snapshot.ts',
    '__tests__/helpers/css-rules.ts',
    'features/chrome/__tests__/SectionNavigation.setup.tsx',
    'scripts/lib/push-selection.ts',
    'scripts/ci/verify.ts',
    'scripts/gates/manifest.ts',
    'docs/policy-test-ledger.md',
    'biome.json',
    'vercel.json',
    '.gitignore',
    'components/Foo/__snapshots__/Foo.test.tsx.snap',
    'app/icon.png',
    'something/new.xyz',
  ])('falls back to the full suite for %s', (path) => {
    expect(classifyChange(modified(path)).kind).toBe('full');
  });

  it.each(['D', 'T', 'U', 'R100'])('falls back to the full suite on status %s', (status) => {
    expect(classifyChange({ status, path: 'lib/env.ts' }).kind).toBe('full');
  });

  it('names the first path that forces the full suite', () => {
    expect(fullReasonFor([modified('lib/a.ts'), modified('package.json')])).toContain(
      'package.json',
    );
    expect(fullReasonFor([modified('lib/a.ts'), { status: 'A', path: 'lib/b.ts' }])).toBe(
      undefined,
    );
  });
});

describe('parseRefUpdates', () => {
  it('reads the four fields of each line and drops deletions and blank lines', () => {
    const input = [
      `refs/heads/feat/a ${'a'.repeat(40)} refs/heads/feat/a ${'b'.repeat(40)}`,
      `(delete) ${ZERO_SHA} refs/heads/feat/old ${'c'.repeat(40)}`,
      '',
    ].join('\n');
    expect(parseRefUpdates(input)).toEqual([
      { localSha: 'a'.repeat(40), remoteSha: 'b'.repeat(40), remoteRef: 'refs/heads/feat/a' },
    ]);
  });

  it('returns no update for empty input', () => {
    expect(parseRefUpdates('\n')).toEqual([]);
  });
});

describe('resolveRange', () => {
  let repo = '';

  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: 'pipe', env: hermeticEnv() })
      .toString()
      .trim();

  const write = (path: string, body: string) => {
    mkdirSync(dirname(join(repo, path)), { recursive: true });
    writeFileSync(join(repo, path), body);
  };

  const commit = (files: Record<string, string>) => {
    for (const [path, body] of Object.entries(files)) write(path, body);
    git('add', '-A');
    git('commit', '-q', '--no-verify', '-m', 'chore(test): step');
    return git('rev-parse', 'HEAD');
  };

  const update = (localSha: string, remoteSha: string) => [
    { localSha, remoteSha, remoteRef: 'refs/heads/feat/a' },
  ];

  beforeEach(() => {
    repo = mkdtempSync(join(tmpdir(), 'push-selection-'));
    git('init', '-q');
    git('config', 'user.email', 'test@example.com');
    git('config', 'user.name', 'test');
    git('config', 'commit.gpgsign', 'false');
  });

  afterEach(() => rmSync(repo, { recursive: true, force: true }));

  it(
    'lists what the new commits change against the remote sha',
    () => {
      const base = commit({ 'lib/a.ts': 'a', 'lib/b.ts': 'b' });
      const head = commit({ 'lib/a.ts': 'changed', 'lib/c.ts': 'c' });
      expect(resolveRange(update(head, base), { cwd: repo })).toEqual({
        kind: 'changes',
        files: [modified('lib/a.ts'), { status: 'A', path: 'lib/c.ts' }],
      });
    },
    SUBPROCESS_TEST_TIMEOUT_MS,
  );

  it(
    'uses the merge base with origin/main for a new branch',
    () => {
      const base = commit({ 'lib/a.ts': 'a' });
      git('update-ref', 'refs/remotes/origin/main', base);
      commit({ 'lib/b.ts': 'b' });
      const head = commit({ 'lib/c.ts': 'c' });
      expect(resolveRange(update(head, ZERO_SHA), { cwd: repo })).toEqual({
        kind: 'changes',
        files: [
          { status: 'A', path: 'lib/b.ts' },
          { status: 'A', path: 'lib/c.ts' },
        ],
      });
      expect(resolveRange(null, { cwd: repo }).kind).toBe('changes');
    },
    SUBPROCESS_TEST_TIMEOUT_MS,
  );

  it(
    'shows a rename as a deletion and an addition',
    () => {
      const base = commit({ 'lib/a.ts': 'the same body' });
      git('mv', 'lib/a.ts', 'lib/z.ts');
      const head = commit({});
      expect(resolveRange(update(head, base), { cwd: repo })).toEqual({
        kind: 'changes',
        files: [
          { status: 'D', path: 'lib/a.ts' },
          { status: 'A', path: 'lib/z.ts' },
        ],
      });
    },
    SUBPROCESS_TEST_TIMEOUT_MS,
  );

  it(
    'adds uncommitted and untracked files to the pushed ones',
    () => {
      const base = commit({ 'lib/a.ts': 'a', 'lib/b.ts': 'b' });
      const head = commit({ 'lib/a.ts': 'changed' });
      write('lib/b.ts', 'edited');
      write('lib/new.ts', 'new');
      const range = resolveRange(update(head, base), { cwd: repo });
      expect(range.kind === 'changes' && range.files.map((file) => file.path)).toEqual([
        'lib/a.ts',
        'lib/b.ts',
        'lib/new.ts',
      ]);
    },
    SUBPROCESS_TEST_TIMEOUT_MS,
  );

  it(
    'names every file the tests read that the push does not carry',
    () => {
      commit({ 'lib/a.ts': 'a', 'lib/b.ts': 'b' });
      write('lib/b.ts', 'edited');
      write('lib/new.ts', 'new');
      const warning = uncommittedWarning({ cwd: repo }).join('\n');
      expect(warning).toContain('2 uncommitted files');
      expect(warning).toContain('lib/b.ts');
      expect(warning).toContain('lib/new.ts');
    },
    SUBPROCESS_TEST_TIMEOUT_MS,
  );

  it(
    'says nothing when every file is committed',
    () => {
      commit({ 'lib/a.ts': 'a' });
      expect(uncommittedWarning({ cwd: repo })).toEqual([]);
    },
    SUBPROCESS_TEST_TIMEOUT_MS,
  );

  it(
    'is full when the range cannot be resolved',
    () => {
      const base = commit({ 'lib/a.ts': 'a' });
      const head = commit({ 'lib/a.ts': 'b' });
      const opts = { cwd: repo };
      expect(resolveRange([], opts).kind).toBe('full');
      expect(resolveRange(update(head, UNKNOWN_SHA), opts).kind).toBe('full');
      expect(resolveRange(update(head, ZERO_SHA), opts).kind).toBe('full');
      expect(resolveRange(null, opts).kind).toBe('full');
      expect(resolveRange(update(base, ZERO_SHA), opts)).toEqual({
        kind: 'full',
        reason: expect.stringContaining('not the checked-out HEAD'),
      });
    },
    SUBPROCESS_TEST_TIMEOUT_MS,
  );
});

describe('reader detection', () => {
  it('takes its base pattern from the policy test ledger', () => {
    expect(readerPattern(ledger)).toContain('readFile|readdir|globSync');
  });

  it('throws when the ledger no longer holds the pattern', () => {
    expect(() => readerPattern('# Policy test ledger')).toThrow(/pattern/);
  });

  it(
    'finds files that read, spawn or import a computed path, and no plain module',
    () => {
      const repo = mkdtempSync(join(tmpdir(), 'push-readers-'));
      const git = (...args: string[]) =>
        execFileSync('git', args, { cwd: repo, stdio: 'pipe', env: hermeticEnv() });
      const files: Record<string, string> = {
        'reads.test.ts': "import { statSync } from 'node:fs';",
        'spawns.test.ts': "import { execFileSync } from 'node:child_process';",
        'lazy.ts': "const run = () => import('fs/promises');",
        'computed.ts': 'const load = (name) => import(name);',
        'plain.ts': "import { value } from './other';",
        'typed.ts': "type Run = typeof import('./other');",
      };
      try {
        git('init', '-q');
        for (const [name, body] of Object.entries(files)) writeFileSync(join(repo, name), body);
        expect(readerFiles(readerPattern(ledger), { cwd: repo })).toEqual([
          'computed.ts',
          'lazy.ts',
          'reads.test.ts',
          'spawns.test.ts',
        ]);
      } finally {
        rmSync(repo, { recursive: true, force: true });
      }
    },
    SUBPROCESS_TEST_TIMEOUT_MS,
  );
});

describe('selectionFrom', () => {
  const specs = {
    all: ['a.test.ts', 'b.test.ts', 'c.test.ts', 'd.test.ts'],
    policy: ['b.test.ts'],
    changed: ['a.test.ts', 'b.test.ts'],
    reading: ['a.test.ts', 'c.test.ts'],
  };

  it('counts each selected file once, under its strongest reason', () => {
    expect(selectionFrom(specs)).toEqual({
      mode: 'selected',
      files: ['a.test.ts', 'b.test.ts', 'c.test.ts'],
      total: 4,
      reasons: { changed: 2, policy: 0, reading: 1 },
    });
  });

  it('is full when the policy project is empty', () => {
    expect(selectionFrom({ ...specs, policy: [] }).mode).toBe('full');
  });
});

describe('summaryLines', () => {
  const selected = {
    mode: 'selected' as const,
    files: ['a.test.ts'],
    total: 9,
    reasons: { changed: 1, policy: 0, reading: 0 },
  };
  const passedClaim = /(full|whole) (unit )?suite passed|all tests passed/i;

  it('states the mode, the counts and what a partial run does not cover', () => {
    const lines = summaryLines(selected, { changedFiles: 1, suiteRan: true });
    const text = lines.join('\n');
    expect(lines[0]).toBe('Mode: selected. 1 of 9 unit test files for 1 changed file.');
    expect(text).toContain('Coverage thresholds were not checked');
    expect(lines.at(-1)).toContain('does not replace `pnpm ci:full`');
    expect(text).not.toMatch(passedClaim);
  });

  it('states why the full suite ran and still claims no pass', () => {
    const lines = summaryLines(
      { mode: 'full', reason: 'package.json: a package manifest' },
      { changedFiles: 1, suiteRan: true },
    );
    expect(lines[0]).toBe('Mode: full. package.json: a package manifest');
    expect(lines.at(-1)).toContain('pnpm ci:full');
    expect(lines.join('\n')).not.toMatch(passedClaim);
  });

  it('says when the unit tests did not run', () => {
    const lines = summaryLines(selected, { changedFiles: 1, suiteRan: false });
    expect(lines.join('\n')).toContain('No unit test ran');
  });
});
