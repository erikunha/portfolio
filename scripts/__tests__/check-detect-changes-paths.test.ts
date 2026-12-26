import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runGate } from '@/__tests__/helpers/gate-command';
import { inheritedEnvWithIsolatedGit } from '@/__tests__/helpers/hermetic-git';
import { AI_PATHS, APP_PATHS, IGNORED_PATHS, UI_PATHS } from '../ci/detect-changes-paths.ts';
import {
  assertResolves,
  classifyPathspec,
  globMatches,
  unclassifiedFiles,
} from '../gates/check-detect-changes-paths.ts';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;

describe('classifyPathspec', () => {
  it('classifies literal, glob, and exclude pathspecs with the right base', () => {
    expect(classifyPathspec('features/ask/')).toEqual({ kind: 'literal', base: 'features/ask/' });
    expect(classifyPathspec('__tests__/ask-*')).toEqual({ kind: 'glob', base: '__tests__/ask-*' });
    expect(classifyPathspec(':(exclude)evals/**')).toEqual({
      kind: 'exclude',
      base: 'evals',
    });
    expect(classifyPathspec(':(exclude)lib/env.test.ts')).toEqual({
      kind: 'exclude',
      base: 'lib/env.test.ts',
    });
  });
});

describe('globMatches', () => {
  const fs = { existsSync: () => true, readdirSync: () => ['ask-a.test.ts', 'other.test.ts'] };
  it('matches when >=1 entry shares the prefix', () => {
    expect(globMatches('__tests__/ask-*', fs)).toBe(true);
  });
  it('does not match when no entry shares the prefix', () => {
    expect(globMatches('__tests__/zzz-*', fs)).toBe(false);
  });
  it('does not match when the directory is missing', () => {
    expect(globMatches('__tests__/ask-*', { existsSync: () => false, readdirSync: () => [] })).toBe(
      false,
    );
  });
});

describe('assertResolves', () => {
  it('passes a literal whose path exists', () => {
    expect(assertResolves('features/ask/', { existsSync: () => true })).toEqual({ ok: true });
  });
  it('fails a literal whose path is missing (the orphaned-filter case)', () => {
    const v = assertResolves('lib/moved/', { existsSync: () => false });
    expect(v.ok).toBe(false);
    expect(v.ok === false && v.reason).toContain('literal');
  });
  it('fails a glob with no matches', () => {
    const v = assertResolves('__tests__/zzz-*', {
      existsSync: () => true,
      readdirSync: () => ['a'],
    });
    expect(v.ok).toBe(false);
    expect(v.ok === false && v.reason).toContain('glob');
  });
  it('fails a stale exclude whose base is gone', () => {
    const v = assertResolves(':(exclude)evals/**', { existsSync: () => false });
    expect(v.ok).toBe(false);
    expect(v.ok === false && v.reason).toContain('exclude');
  });
});

describe('unclassifiedFiles (fail closed for new root and scripts files)', () => {
  it('flags a root file and a scripts file that no filter or ignore entry covers', () => {
    expect(unclassifiedFiles(['brand-new.config.ts', 'scripts/brand-new.mjs'])).toEqual([
      'brand-new.config.ts',
      'scripts/brand-new.mjs',
    ]);
  });

  it('accepts a document that needs no job', () => {
    expect(unclassifiedFiles(['docs/readme.md'])).toEqual([]);
  });

  it.each([
    'next.config.ts',
    'instrumentation.ts',
    'vercel.json',
    'postcss.config.mjs',
    'tsconfig.json',
    '.nvmrc',
    'patches/',
  ])('arms the app filter for %s', (file) => {
    expect(APP_PATHS).toContain(file);
  });

  it(
    'classifies every git-tracked file',
    () => {
      const tracked = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' })
        .split('\0')
        .filter(Boolean);
      expect(unclassifiedFiles(tracked)).toEqual([]);
    },
    SUBPROCESS_TEST_TIMEOUT_MS,
  );

  it('lists no ignore entry that also arms a filter', () => {
    const armed = [...AI_PATHS, ...APP_PATHS, ...UI_PATHS];
    expect(IGNORED_PATHS.filter((p) => armed.includes(p))).toEqual([]);
  });
});

describe('the command check:detect-changes-paths runs', {
  timeout: SUBPROCESS_TEST_TIMEOUT_MS,
}, () => {
  const git = (cwd: string, ...args: string[]) =>
    execFileSync('git', args, { cwd, env: inheritedEnvWithIsolatedGit(), encoding: 'utf8' });

  function treeNamedLikeThisOne(): string {
    const root = mkdtempSync(join(tmpdir(), 'detect-changes-paths-'));
    const tracked = git(process.cwd(), 'ls-files', '-z').split('\0').filter(Boolean);
    for (const file of tracked) {
      mkdirSync(dirname(join(root, file)), { recursive: true });
      writeFileSync(join(root, file), '{}');
    }
    git(root, 'init', '-q');
    git(root, 'add', '-A', '-f');
    return root;
  }

  it('exits 0 on this tree, and 2 on an unclassified file or a path that left', () => {
    const root = treeNamedLikeThisOne();
    const check = () => runGate('check:detect-changes-paths', { cwd: root });
    const clean = check();
    writeFileSync(join(root, 'seeded-unclassified.xyz'), '');
    git(root, 'add', 'seeded-unclassified.xyz');
    const unclassified = check();
    rmSync(join(root, 'package.json'));
    const orphaned = check();
    rmSync(root, { recursive: true, force: true });

    expect(clean.status, clean.output).toBe(0);
    expect(unclassified.output).toContain('x seeded-unclassified.xyz');
    expect(unclassified.status).toBe(2);
    expect(orphaned.output).toContain('x package.json');
    expect(orphaned.status).toBe(2);
  });
});
