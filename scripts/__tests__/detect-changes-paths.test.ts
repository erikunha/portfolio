import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { inheritedEnvWithIsolatedGit } from '@/__tests__/helpers/hermetic-git';
import { computeCategories } from '../ci/detect-changes.ts';
import { AI_PATHS, APP_PATHS, UI_PATHS } from '../ci/detect-changes-paths.ts';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;

describe('detect-changes manifest', () => {
  it('exports non-empty path arrays (anti-vacuous)', () => {
    expect(AI_PATHS.length).toBeGreaterThan(0);
    expect(APP_PATHS.length).toBeGreaterThan(0);
    expect(UI_PATHS.length).toBeGreaterThan(0);
  });

  it('keeps the load-bearing anchor pathspecs (guards against a truncated copy)', () => {
    expect(AI_PATHS).toContain('evals/ask/');
    expect(AI_PATHS).toContain('features/ask/');
    expect(APP_PATHS).toContain('.github/workflows/');
    expect(APP_PATHS).toContain('package.json');
    expect(UI_PATHS).toContain(':(exclude)evals/**');
  });

  it('arms the browser jobs when only a Playwright spec or baseline changes', () => {
    expect(
      APP_PATHS,
      'a tests/ change must arm e2e-functional, or a spec-only PR merges with its own spec never run',
    ).toContain('tests/');
    expect(
      UI_PATHS,
      'a tests/visual/ change must arm e2e-visual, or a baseline-only PR merges unchecked',
    ).toContain('tests/visual/');
  });

  it('keeps ui inside app: every literal ui entry sits under an app entry', () => {
    const literal = (xs: readonly string[]) =>
      xs.filter((p) => !p.startsWith(':(exclude)') && p !== 'package.json');
    for (const p of literal(UI_PATHS)) {
      expect(
        APP_PATHS.some((appPath) => p.startsWith(appPath)),
        `${p} arms ui but no app entry covers it`,
      ).toBe(true);
    }
  });

  it.each([
    ['AI_PATHS', AI_PATHS],
    ['APP_PATHS', APP_PATHS],
    ['UI_PATHS', UI_PATHS],
  ])('lists no pathspec twice in %s', (_name, paths) => {
    expect(paths.filter((p, index) => paths.indexOf(p) !== index)).toEqual([]);
  });

  it.each([
    '.github/workflows/ci.yml',
    'scripts/ci/install-playwright-browsers.ts',
    'scripts/ci/wait-argos-reference.ts',
    'instrumentation.ts',
    'tests/support/user.ts',
  ])('arms ui for %s, which the visual job runs', (path) => {
    expect(UI_PATHS).toContain(path);
  });

  it('arms ai for the workflow that runs the eval', () => {
    expect(AI_PATHS).toContain('.github/workflows/ai-eval.yml');
  });

  it('arms the ui gates for a Playwright e2e spec through its own entry', () => {
    expect(UI_PATHS).toContain('tests/e2e/');
  });
});

describe('test-only diffs', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it.each(['tests/visual/visual.spec.ts-snapshots/x.png', 'tests/e2e/contact.spec.ts'])(
    'runs UI and app gates for %s alone',
    (path) => {
      const dir = mkdtempSync(join(tmpdir(), 'dc-test-path-'));
      const git = (...args: string[]) =>
        execFileSync('git', args, {
          cwd: dir,
          env: inheritedEnvWithIsolatedGit(),
          encoding: 'utf8',
        }).trim();
      try {
        git('init', '--quiet');
        mkdirSync(dirname(join(dir, path)), { recursive: true });
        writeFileSync(join(dir, path), 'fixture');
        git('add', '--', path);
        const changed = (paths: readonly string[]) =>
          Boolean(git('diff', '--cached', '--name-only', '--', ...paths));
        expect(
          computeCategories({
            aiChanged: changed(AI_PATHS),
            appChanged: changed(APP_PATHS),
            uiChanged: changed(UI_PATHS),
            pkgRenderChanged: false,
          }),
        ).toEqual({ ai: false, app: true, ui: true, contact: false });
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
  );

  it('keeps a diff of only the env test out of the UI gate', () => {
    const path = ['lib', 'env.test.ts'].join('/');
    const dir = mkdtempSync(join(tmpdir(), 'dc-test-path-'));
    const git = (...args: string[]) =>
      execFileSync('git', args, {
        cwd: dir,
        env: inheritedEnvWithIsolatedGit(),
        encoding: 'utf8',
      }).trim();
    try {
      git('init', '--quiet');
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      writeFileSync(join(dir, path), 'fixture');
      git('add', '--', path);
      const changed = (paths: readonly string[]) =>
        Boolean(git('diff', '--cached', '--name-only', '--', ...paths));
      expect(
        computeCategories({
          aiChanged: changed(AI_PATHS),
          appChanged: changed(APP_PATHS),
          uiChanged: changed(UI_PATHS),
          pkgRenderChanged: false,
        }),
      ).toEqual({ ai: false, app: true, ui: false, contact: false });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
