import { cpus, loadavg } from 'node:os';
import path from 'node:path';
import { defineConfig } from 'vitest/config';
import type { Reporter, TestModule } from 'vitest/node';

const ISO_DATE_LENGTH = 10;
const SECOND_MS = 1000;
const FAILED_EXIT_CODE = 1;
const LOAD_DIGITS = 2;

export const UNIT_FILE_BUDGET_MS = 45 * SECOND_MS;
const IN_FLIGHT_POLL_MS = 15 * SECOND_MS;
export const SUITE_WARN_MS = 220 * SECOND_MS;
export const SLOWEST_RUNNER_RATIO = 1.64;

export const COVERAGE_THRESHOLDS = {
  lines: 80,
  branches: 70,
  functions: 80,
  statements: 80,
} as const;

function seconds(ms: number): string {
  return (ms / SECOND_MS).toFixed(1);
}

function machineLoad(): string {
  const averages = loadavg().map((average) => average.toFixed(LOAD_DIGITS));
  return `load average ${averages.join(' ')} on ${cpus().length} CPUs`;
}

interface FileBudgetOptions {
  budgetMs: number;
  pollMs: number;
  suiteWarnMs: number;
  annotate: boolean;
}

export class FileBudgetReporter implements Reporter {
  private readonly running = new Map<string, { name: string; since: number }>();
  private readonly named = new Set<string>();
  private readonly late: string[] = [];
  private timer: NodeJS.Timeout | undefined;
  private startedAt = 0;

  constructor(private readonly options: FileBudgetOptions) {}

  onTestRunStart(): void {
    clearInterval(this.timer);
    this.running.clear();
    this.named.clear();
    this.late.length = 0;
    this.startedAt = Date.now();
    this.timer = setInterval(() => this.nameStalled(), this.options.pollMs);
    this.timer.unref();
  }

  onTestModuleQueued(module: TestModule): void {
    this.running.set(module.moduleId, { name: module.relativeModuleId, since: Date.now() });
  }

  onTestModuleEnd(module: TestModule): void {
    this.running.delete(module.moduleId);
    const { environmentSetupDuration, prepareDuration, collectDuration, setupDuration, duration } =
      module.diagnostic();
    const total =
      environmentSetupDuration + prepareDuration + collectDuration + setupDuration + duration;
    if (total <= this.options.budgetMs) return;
    this.late.push(
      `${module.relativeModuleId} took ${Math.round(total)}ms, over the ${this.options.budgetMs}ms per-file budget (${machineLoad()})`,
    );
  }

  onTestRunEnd(): void {
    clearInterval(this.timer);
    this.reportWallTime(Date.now() - this.startedAt);
    if (this.late.length === 0) return;
    process.stderr.write(`unit file budget exceeded:\n${this.late.join('\n')}\n`);
    process.exitCode = FAILED_EXIT_CODE;
  }

  private reportWallTime(wallMs: number): void {
    process.stdout.write(`unit suite wall time ${seconds(wallMs)}s\n`);
    if (!this.options.annotate || wallMs <= this.options.suiteWarnMs) return;
    process.stdout.write(
      `::warning::unit suite wall time ${seconds(wallMs)}s is over ${seconds(this.options.suiteWarnMs)}s, so a runner ${SLOWEST_RUNNER_RATIO} times slower would pass the unit step limit\n`,
    );
  }

  private nameStalled(): void {
    const now = Date.now();
    for (const [id, { name, since }] of this.running) {
      if (now - since <= this.options.budgetMs || this.named.has(id)) continue;
      this.named.add(id);
      process.stderr.write(
        `${name} still running after ${now - since}ms, over the ${this.options.budgetMs}ms per-file budget (${machineLoad()})\n`,
      );
    }
  }
}

export const DOM_TS_TEST = '**/*.dom.test.ts';
export const POLICY_TESTS = [
  '__tests__/meta/**/*.test.{ts,mjs}',
  '__tests__/ci/**/*.test.{ts,mjs}',
  'scripts/__tests__/**/*.test.{ts,mjs}',
];

const SHARD = process.env.UNIT_SHARD || undefined;
export const SHARD_RUN = SHARD !== undefined;
const SHARD_OPTION = SHARD === undefined ? {} : { shard: SHARD };

const PROPERTY_SETUP = './tests/mocks/fast-check-setup.ts';
export const LEAK_GUARD_SETUP = './tests/mocks/leak-guard-setup.ts';
const DIGEST_SETUP = './tests/mocks/on-thread-digest-setup.ts';

export const REDIS_TESTS = '**/*.redis.test.ts';

export const EXPECT_OPTIONS = { requireAssertions: true } as const;

export const TEST_RESOLVE = {
  alias: {
    '@': path.resolve(import.meta.dirname, '.'),
    'server-only': path.resolve(import.meta.dirname, 'tests/mocks/server-only.ts'),
  },
};

const EXCLUDED = [
  '**/node_modules/**',
  '**/tests/a11y/**',
  '**/tests/e2e/**',
  '**/tests/inp/**',
  '**/tests/visual/**',
  '**/.claude/**',
  '**/.worktrees/**',
  '.stryker-tmp/**',
  '.stryker-changed-*/**',
  REDIS_TESTS,
];

export default defineConfig({
  test: {
    env: { BUILD_DATE: new Date().toISOString().slice(0, ISO_DATE_LENGTH) },
    reporters: [
      ...(process.env.GITHUB_ACTIONS ? ['github-actions' as const] : []),
      'verbose',
      new FileBudgetReporter({
        budgetMs: UNIT_FILE_BUDGET_MS,
        pollMs: IN_FLIGHT_POLL_MS,
        suiteWarnMs: SUITE_WARN_MS,
        annotate: Boolean(process.env.GITHUB_ACTIONS),
      }),
      ...(SHARD_RUN ? ['blob' as const] : []),
    ],
    globals: false,
    ...SHARD_OPTION,
    expect: EXPECT_OPTIONS,
    unstubEnvs: true,
    globalSetup: ['./tests/global-tmpdir.ts'],
    projects: [
      {
        extends: true,
        test: {
          name: 'unit-dom',
          environment: 'jsdom',
          setupFiles: ['./tests/mocks/rtl-setup.ts', PROPERTY_SETUP, LEAK_GUARD_SETUP],
          include: ['**/*.test.tsx', DOM_TS_TEST],
          exclude: EXCLUDED,
        },
      },
      {
        extends: true,
        test: {
          name: 'unit-node',
          environment: 'node',
          setupFiles: [PROPERTY_SETUP, DIGEST_SETUP, LEAK_GUARD_SETUP],
          include: ['**/*.test.{ts,mjs}'],
          exclude: [...EXCLUDED, DOM_TS_TEST, ...POLICY_TESTS],
        },
      },
      {
        extends: true,
        test: {
          name: 'policy',
          environment: 'node',
          setupFiles: [LEAK_GUARD_SETUP],
          include: POLICY_TESTS,
          exclude: [...EXCLUDED, DOM_TS_TEST],
        },
      },
    ],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary', 'html'],
      thresholds: SHARD_RUN ? {} : { ...COVERAGE_THRESHOLDS },
      include: [
        'lib/**',
        'components/**',
        'features/**',
        'evals/**',
        'app/**',
        'design-system/components/**',
      ],
      exclude: [
        '**/node_modules/**',
        '**/__tests__/**',
        '**/tests/**',
        '**/content/**',
        '**/*.test.*',
        '**/*.spec.*',
        '**/index.ts',
        '**/*.e2e.ts',
        '**/*.module.css',
        '**/*.mjs',
        '**/*.md',
        '**/*.mdx',
      ],
      reportsDirectory: 'coverage',
    },
  },
  resolve: TEST_RESOLVE,
});
