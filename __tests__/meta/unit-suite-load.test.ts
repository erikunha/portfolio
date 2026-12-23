import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TestModule } from 'vitest/node';
import { FileBudgetReporter } from '@/vitest.config';

const machine = vi.hoisted(() => ({
  loadavg: vi.fn((): number[] => []),
  cpus: vi.fn((): object[] => []),
}));

vi.mock('node:os', async (importOriginal) => ({
  ...(await importOriginal<typeof import('node:os')>()),
  loadavg: machine.loadavg,
  cpus: machine.cpus,
}));

const BUDGET_MS = 1000;
const POLL_MS = 100;
const PAST_BUDGET_MS = 1500;
const UNREACHABLE_WARN_MS = 3_600_000;
const BUSY_LOAD = [31.5, 20, 9.254];
const IDLE_LOAD = [0.5, 0.25, 0.1];
const CPU_COUNT = 12;
const BUSY_STATE = 'load average 31.50 20.00 9.25 on 12 CPUs';

function fakeModule(id: string, totalMs: number): TestModule {
  return {
    moduleId: id,
    relativeModuleId: id,
    diagnostic: () => ({
      environmentSetupDuration: 0,
      prepareDuration: 0,
      collectDuration: 0,
      setupDuration: 0,
      duration: totalMs,
    }),
  } as unknown as TestModule;
}

function startedReporter(): FileBudgetReporter {
  const reporter = new FileBudgetReporter({
    budgetMs: BUDGET_MS,
    pollMs: POLL_MS,
    suiteWarnMs: UNREACHABLE_WARN_MS,
    annotate: false,
  });
  reporter.onTestRunStart();
  return reporter;
}

function onABusyMachine(): () => string {
  vi.useFakeTimers();
  machine.loadavg.mockReturnValue(BUSY_LOAD);
  machine.cpus.mockReturnValue(Array.from({ length: CPU_COUNT }, () => ({})));
  vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
  const written = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
  return () => written.mock.calls.map(([chunk]) => String(chunk)).join('');
}

describe('a file over the per-file budget', () => {
  const originalExitCode = process.exitCode;

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    process.exitCode = originalExitCode;
  });

  it('is reported with the load and CPU count seen when it ended, not when the run ended', () => {
    const errors = onABusyMachine();
    const reporter = startedReporter();

    reporter.onTestModuleEnd(fakeModule('slow.test.ts', BUDGET_MS * 2));
    machine.loadavg.mockReturnValue(IDLE_LOAD);
    reporter.onTestRunEnd();

    expect(errors()).toContain(
      `slow.test.ts took ${BUDGET_MS * 2}ms, over the ${BUDGET_MS}ms per-file budget (${BUSY_STATE})`,
    );
  });

  it('is named while still running with the load and CPU count of the machine', () => {
    const errors = onABusyMachine();
    const reporter = startedReporter();

    reporter.onTestModuleQueued(fakeModule('stalled.test.ts', 0));
    vi.advanceTimersByTime(PAST_BUDGET_MS);
    reporter.onTestRunEnd();

    expect(errors()).toMatch(/stalled\.test\.ts still running after \d+ms/);
    expect(errors()).toContain(`per-file budget (${BUSY_STATE})`);
  });
});
