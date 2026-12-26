import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  realpathSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { afterEach, expect, it } from 'vitest';
import {
  baseConfig,
  changedConfig,
  cleanupFixtures,
  fixture,
  fixtureEntries,
  modules,
  nestedChangedPayload,
  nestedFullPayload,
  read,
  reportFiles,
  runNode,
  SUBPROCESS_TEST_TIMEOUT_MS,
  sandboxProbe,
  sourcePath,
} from './fixtures/mutation-changed-outcomes-harness.ts';

afterEach(cleanupFixtures);

const LITERAL_GLOB = 'literal-glob.mjs';

it('isolates overlapping Stryker sandboxes inside the repository', {
  timeout: 45_000,
}, async () => {
  const project = fixture();
  const firstRun = project.run('first', { MUTATION_TEST_RUN: 'first' });
  let firstSettled = false;
  firstRun.then(
    () => {
      firstSettled = true;
    },
    () => {
      firstSettled = true;
    },
  );
  const firstTrace = join(project.traces, 'first');
  while (!existsSync(firstTrace) && !firstSettled) await delay(20);
  const firstSandboxReady = existsSync(firstTrace);
  const [firstOutcome, secondOutcome] = await Promise.allSettled([
    firstRun,
    project.run('second', { MUTATION_TEST_RUN: 'second' }),
  ]);
  if (firstOutcome.status === 'rejected') throw firstOutcome.reason;
  if (secondOutcome.status === 'rejected') throw secondOutcome.reason;
  const first = firstOutcome.value;
  const second = secondOutcome.value;
  for (const result of [first, second]) {
    expect(result.code, result.stderr || result.stdout).toBe(0);
    expect(result.summary).toContain(`| ${sourcePath} | 100.0% | 2/2 |`);
    expect(reportFiles(result.artifact)).toEqual([sourcePath]);
  }
  expect(firstSandboxReady).toBe(true);
  const traces = ['first', 'second'].map(
    (name) =>
      JSON.parse(read(join(project.traces, name))) as {
        cwd: string;
        root: string;
        entries: string[];
      },
  );
  const parents = traces.map(({ cwd }) => dirname(cwd));
  expect(parents[0]).not.toBe(parents[1]);
  for (const trace of traces) {
    expect(trace.root).toBe(project.cwd);
    expect(relative(project.cwd, trace.cwd)).not.toMatch(/^\.\./);
    expect(trace.entries).toContain('lib');
    for (const parent of parents) expect(trace.entries).not.toContain(basename(parent));
  }
  expect(readdirSync(project.cwd).sort()).toEqual(fixtureEntries);
  expect(first.artifact).not.toBe(second.artifact);
});

it('isolates full and changed sandboxes in both directions', {
  timeout: SUBPROCESS_TEST_TIMEOUT_MS,
}, async () => {
  type SandboxObservation = {
    root: string;
    parent: string;
    entries: string[];
    inputs: string[];
    selected: string[];
    copied: string[];
    bin: string;
    sum: number;
  };
  for (const [firstMode, secondMode] of [
    ['full', 'changed'],
    ['changed', 'full'],
  ] as const) {
    const project = fixture({ projectName: 'repo with spaces' });
    const configs = join(project.cwd, 'scripts/gates');
    mkdirSync(configs, { recursive: true });
    copyFileSync(baseConfig, join(project.cwd, basename(baseConfig)));
    copyFileSync(changedConfig, join(configs, basename(changedConfig)));
    copyFileSync(join(dirname(changedConfig), LITERAL_GLOB), join(configs, LITERAL_GLOB));
    const fixtureModules = join(project.cwd, 'node_modules');
    unlinkSync(fixtureModules);
    mkdirSync(fixtureModules);
    for (const entry of ['.bin', '@stryker-mutator']) {
      symlinkSync(join(modules, entry), join(fixtureModules, entry), 'dir');
    }
    for (const file of [nestedChangedPayload, nestedFullPayload]) {
      const path = join(project.cwd, file);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, 'fixture payload');
    }
    const result = await runNode(
      ['--input-type=module', '--eval', sandboxProbe, firstMode, secondMode, project.reports],
      project.cwd,
    );
    expect(result.code, result.stderr || result.stdout).toBe(0);
    const { first, second, visitedPeer } = JSON.parse(result.stdout) as {
      first: SandboxObservation;
      second: SandboxObservation;
      visitedPeer: string[];
    };
    expect(first.parent).not.toBe(second.parent);
    for (const sandbox of [first, second]) {
      expect(sandbox.root).toBe(project.cwd);
      expect(dirname(sandbox.parent)).toBe(project.cwd);
      expect(sandbox.selected).toEqual([sourcePath]);
      expect(sandbox.sum).toBe(7);
      expect(sandbox.bin).toBe(realpathSync(join(fixtureModules, '.bin', 'tsx')));
      expect.soft(sandbox.copied).toContain(nestedChangedPayload);
      expect(existsSync(sandbox.parent)).toBe(false);
    }
    const foreignParent = basename(first.parent);
    expect.soft(visitedPeer, `${secondMode} dependency scan after ${firstMode}`).toEqual([]);
    expect
      .soft(
        second.inputs.map((file) => file.split('/')[0]),
        `${secondMode} enumerated inputs`,
      )
      .not.toContain(foreignParent);
    expect
      .soft(second.entries, `${secondMode} sandbox started after ${firstMode}`)
      .not.toContain(foreignParent);
    const changed = firstMode === 'changed' ? first : second;
    expect(changed.copied).toContain(nestedFullPayload);
  }
  const inPlace = fixture();
  const smoke = await inPlace.runBase(['--inPlace']);
  expect(smoke.code, smoke.stderr || smoke.stdout).toBe(0);
  expect(reportFiles(inPlace.cwd)).toEqual([sourcePath]);
});
