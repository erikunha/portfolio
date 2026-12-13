import { describe, expect, it, vi } from 'vitest';
import {
  type ListRun,
  type ListRunner,
  listPlaywright,
  parseListing,
  type RunnerEnv,
} from './playwright-listing';

const FAILED_STATUS = 1;
const REPORT_ROOT = '/repo/tests';

function listing(files: Record<string, string[]>): string {
  return JSON.stringify({
    config: { rootDir: REPORT_ROOT },
    suites: Object.entries(files).map(([file, projects]) => ({
      file,
      specs: [{ tests: projects.map((projectName) => ({ projectName })) }],
    })),
  });
}

function ok(stdout: string): ListRun {
  return { status: 0, stdout, stderr: '' };
}

function filesOf(run: ListRun): string[] {
  return parseListing(run).suites.map((suite) => suite.file);
}

describe('parseListing', () => {
  it('reads every spec file of a successful listing', () => {
    expect(filesOf(ok(listing({ 'a.spec.ts': ['chromium'], 'b.spec.ts': ['webkit'] })))).toEqual([
      'a.spec.ts',
      'b.spec.ts',
    ]);
  });

  it('refuses a listing whose process failed, and carries what it printed to stderr', () => {
    const failed = {
      status: FAILED_STATUS,
      stdout: listing({ 'a.spec.ts': ['x'] }),
      stderr: 'boom',
    };
    expect(() => parseListing(failed)).toThrow(/failed with 1.*boom/s);
  });

  it('refuses a listing whose process could not start or timed out', () => {
    const killed = { status: null, stdout: '', stderr: '', error: new Error('spawn ENOENT') };
    expect(() => parseListing(killed)).toThrow(/could not run.*spawn ENOENT/s);
  });

  it('refuses a listing that printed nothing', () => {
    expect(() => parseListing(ok('  \n'))).toThrow(/printed nothing/);
  });

  it('refuses output that is not JSON', () => {
    expect(() => parseListing(ok('Error: config failed'))).toThrow(/not JSON/);
  });

  it('refuses a listing that holds no test, whatever its shape', () => {
    expect(() =>
      parseListing(ok(JSON.stringify({ config: { rootDir: '/r' }, suites: [] }))),
    ).toThrow(/lists no test/);
    expect(() => parseListing(ok(listing({ 'a.spec.ts': [] })))).toThrow(/lists no test/);
  });

  it('counts a test nested in a describe block', () => {
    const nested = JSON.stringify({
      config: { rootDir: '/r' },
      suites: [
        {
          file: 'a.spec.ts',
          suites: [{ file: 'a.spec.ts', specs: [{ tests: [{ projectName: 'c' }] }] }],
        },
      ],
    });
    expect(filesOf(ok(nested))).toEqual(['a.spec.ts']);
  });
});

describe('listPlaywright', () => {
  function runnerReturning(...outputs: string[]): { runner: ListRunner; calls: RunnerEnv[] } {
    const calls: RunnerEnv[] = [];
    const queue = [...outputs];
    const runner: ListRunner = (env) => {
      calls.push(env);
      return ok(queue.shift() ?? '');
    };
    return { runner, calls };
  }

  it('reads the disk again on every call, so a spec added between two listings shows up', () => {
    const { runner } = runnerReturning(
      listing({ 'a.spec.ts': ['chromium'] }),
      listing({ 'a.spec.ts': ['chromium'], 'b.spec.ts': ['chromium'] }),
    );

    const first = listPlaywright({}, runner).suites.map((suite) => suite.file);
    const second = listPlaywright({}, runner).suites.map((suite) => suite.file);

    expect(first).toEqual(['a.spec.ts']);
    expect(second).toEqual(['a.spec.ts', 'b.spec.ts']);
  });

  it('hands each call the environment of its own runner, so CI on and off never mix', () => {
    const { runner, calls } = runnerReturning(
      listing({ 'a.spec.ts': ['chromium'] }),
      listing({ 'a.spec.ts': ['chromium'] }),
    );

    listPlaywright({ CI: undefined }, runner);
    listPlaywright({ CI: '1' }, runner);

    expect(calls).toEqual([{ CI: undefined }, { CI: '1' }]);
  });

  it('does not keep a failed listing for the next call', () => {
    const failing = vi.fn<ListRunner>(() => ({ status: FAILED_STATUS, stdout: '', stderr: 'x' }));
    expect(() => listPlaywright({}, failing)).toThrow(/failed/);

    const { runner } = runnerReturning(listing({ 'a.spec.ts': ['chromium'] }));
    expect(listPlaywright({}, runner).suites).toHaveLength(1);
  });
});
