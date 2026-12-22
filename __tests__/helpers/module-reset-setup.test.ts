import { describe, expect, it } from 'vitest';
import { runTwiceInOneWorker, SHARED_WORKER_TIMEOUT_MS } from '@/tests/mocks/shared-worker-run';

const DIRTYING_TEST = `import { expect, it, vi } from 'vitest';
import { seen } from './state';

it('starts with fresh modules, real timers and the real fetch, then dirties all three', () => {
  expect(seen).toEqual([]);
  expect(vi.isFakeTimers()).toBe(false);
  expect(vi.isMockFunction(fetch)).toBe(false);
  seen.push('dirty');
  vi.useFakeTimers();
  vi.stubGlobal('fetch', vi.fn());
});
`;

describe('module-reset-setup in a shared worker', { timeout: SHARED_WORKER_TIMEOUT_MS }, () => {
  it('gives the second file fresh modules, real timers and the real fetch', async () => {
    const run = await runTwiceInOneWorker({
      environment: 'node',
      setupFiles: ['tests/mocks/module-reset-setup.ts'],
      modules: { 'state.ts': 'export const seen: string[] = [];\n' },
      test: DIRTYING_TEST,
    });

    expect(run.exitCode, run.output).toBe(0);
    expect(run.workers).toHaveLength(2);
    expect(new Set(run.workers).size).toBe(1);
  });
});
