import { vi } from 'vitest';

export async function runWithTestClock(sleep = vi.fn(async (_ms: number) => undefined)) {
  (await import('@/tests/support/log')).spyOnLog();
  const { runEvaluation } = await import('@/evals/ask/run-evaluation');
  await runEvaluation({
    env: process.env,
    post: async (request) => (await import('@/app/api/ask/route')).POST(request),
    sleep,
  });
}
