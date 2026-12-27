import { matchesGlob, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { nestedWorktreeIgnore } from '@/playwright.config';
import vitestConfig from '@/vitest.config';

const REPO_ROOT = resolve(__dirname, '../..');
const SANDBOX = '.stryker-tmp/sandbox-YRuJuE';
const CHANGED_FILES_SANDBOX = '.stryker-changed-OOqMUE/sandbox-8L7qB7';
const UNIT_TEST = 'lib/rate-limit/rate-limit.getters.test.ts';
const BROWSER_TEST = 'features/ask/ui/InteractiveShell/InteractiveShell.e2e.ts';

interface ProjectShape {
  test?: { name?: unknown; exclude?: string[] };
}

const projects = ((vitestConfig as { test?: { projects?: ProjectShape[] } }).test?.projects ??
  []) as ProjectShape[];

function excludes(project: ProjectShape, file: string): boolean {
  return (project.test?.exclude ?? []).some((pattern) => matchesGlob(file, pattern));
}

describe('a mutation sandbox left behind by a run that crashed', () => {
  it('is not collected as a second copy of the unit suite', () => {
    expect(projects.length).toBeGreaterThan(0);
    const collecting = projects.filter((project) => !excludes(project, `${SANDBOX}/${UNIT_TEST}`));
    expect(collecting.map((project) => project.test?.name)).toEqual([]);
  });

  it('is not collected when a run over the changed files left it', () => {
    const copy = `${CHANGED_FILES_SANDBOX}/${UNIT_TEST}`;
    const collecting = projects.filter((project) => !excludes(project, copy));
    expect(collecting.map((project) => project.test?.name)).toEqual([]);
  });

  it('still runs its own tests when the sandbox is the root of the run', () => {
    expect(projects.some((project) => !excludes(project, UNIT_TEST))).toBe(true);
    const inSandbox = nestedWorktreeIgnore(`${REPO_ROOT}/${SANDBOX}`);
    expect(inSandbox.test(`${REPO_ROOT}/${SANDBOX}/${BROWSER_TEST}`)).toBe(false);
  });

  it('is not collected by the browser suite', () => {
    const ignore = nestedWorktreeIgnore(REPO_ROOT);
    expect(ignore.test(`${REPO_ROOT}/${SANDBOX}/${BROWSER_TEST}`)).toBe(true);
    expect(ignore.test(`${REPO_ROOT}/${BROWSER_TEST}`)).toBe(false);
  });
});
