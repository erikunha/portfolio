import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { dryRunVerdict } from '@/scripts/gates/check-mutation-kills.ts';
import strykerConfig from '@/stryker.config.mjs';

const root = process.cwd();
const read = (path: string) => readFileSync(`${root}/${path}`, 'utf8');

const ESC = String.fromCharCode(27);
const FAILED_RUN = [
  `${ESC}[32m18:37:03 (2340) INFO DryRunExecutor${ESC}[39m Starting initial test run (vitest test runner).`,
  `${ESC}[91m18:37:42 (2340) ERROR DryRunExecutor${ESC}[39m One or more tests failed in the initial test run:`,
  '\tContactSection timezone panel first paint > adds no footer element',
  '\t\tReact state updates ran outside act(): A suspended resource finished loading',
  '\tcreateWordHold > holds a very long unbroken word until the flush',
  '\t\tTest timed out in 5000ms.',
  'If this is a long-running test, pass a timeout value as the last argument.',
  `${ESC}[91m18:37:42 (2340) ERROR Stryker${ESC}[39m There were failed tests in the initial test run.`,
].join('\n');
const PASSED_RUN = [
  `${ESC}[32m06:05:53 (57049) INFO DryRunExecutor${ESC}[39m Starting initial test run.`,
  `${ESC}[32m06:11:00 (57049) INFO DryRunExecutor${ESC}[39m Initial test run succeeded. Ran 4898 tests in 5 minutes and 6 seconds.`,
  `${ESC}[32m06:11:00 (57049) INFO MutationTestExecutor${ESC}[39m The dry-run has been completed successfully.`,
].join('\n');

describe('dryRunVerdict', () => {
  it('names every failing test and its message, and fails the check', () => {
    const verdict = dryRunVerdict({ status: 1, output: FAILED_RUN });

    expect(verdict.code).toBe(1);
    expect(verdict.message).toContain('ContactSection timezone panel first paint > adds no footer');
    expect(verdict.message).toContain('React state updates ran outside act()');
    expect(verdict.message).toContain('createWordHold > holds a very long unbroken word');
    expect(verdict.message).toContain('Test timed out in 5000ms');
    expect(verdict.message).not.toContain('There were failed tests');
  });

  it('passes a run that finished its initial test run with exit 0', () => {
    const verdict = dryRunVerdict({ status: 0, output: PASSED_RUN });

    expect(verdict.code).toBe(0);
    expect(verdict.message).toBe(
      'Initial test run succeeded. Ran 4898 tests in 5 minutes and 6 seconds.',
    );
  });

  it('fails a nonzero exit that names no failing test as an infra error, with the output tail', () => {
    const verdict = dryRunVerdict({
      status: 1,
      output: 'ERROR DryRunExecutor Initial test run timed out!',
    });

    expect(verdict.code).toBe(2);
    expect(verdict.message).toContain('timed out');
  });

  it('does not pass a zero exit that never reported a finished initial run', () => {
    expect(dryRunVerdict({ status: 0, output: '' }).code).toBe(2);
  });

  it('reports a failing test even when the process exit was zero', () => {
    expect(dryRunVerdict({ status: 0, output: FAILED_RUN }).code).toBe(1);
  });
});

describe('the Stryker dry run guard wiring', () => {
  it('package.json exposes the guard as check:mutation-dry-run', () => {
    const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string> };

    expect(pkg.scripts['check:mutation-dry-run']).toBe(
      'tsx scripts/gates/check-mutation-kills.ts --dry-run',
    );
  });

  it('mutation.yml runs it on a pull request, and runs the full mutation only off a pull request', () => {
    const wf = read('.github/workflows/mutation.yml');
    const dryRunJob = wf.slice(wf.indexOf('\n  dry-run:'), wf.indexOf('\n  mutation:'));

    expect(wf).toMatch(/\n {2}pull_request:\n/);
    expect(dryRunJob).toContain('run: pnpm check:mutation-dry-run');
    expect(dryRunJob).not.toContain('if:');
    expect(wf.slice(wf.indexOf('\n  mutation:'))).toContain(
      "if: github.event_name != 'pull_request'",
    );
  });
});

describe('the Stryker vitest settings match the unit suite', () => {
  it('runs the forks pool, the pool the unit suite gets from Vitest, because tests change the working directory', () => {
    expect((strykerConfig as { vitest?: { pool?: string } }).vitest?.pool).toBe('forks');
    expect(read('vitest.config.ts')).not.toMatch(/\bpool\s*:/);
  });

  it('allows the serial initial run more than the five minute default, since it runs the whole suite in one worker', () => {
    const minutes = (strykerConfig as { dryRunTimeoutMinutes?: number }).dryRunTimeoutMinutes;

    expect(minutes).toBeGreaterThanOrEqual(15);
  });
});
