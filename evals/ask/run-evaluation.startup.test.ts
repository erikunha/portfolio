import { afterEach, describe, expect, it, vi } from 'vitest';
import * as calibration from '@/evals/ask/calibration';
import { runEvaluation } from '@/evals/ask/run-evaluation';

const originalArgv = process.argv;
const exited = new Error('CLI exited');

afterEach(() => {
  process.argv = originalArgv;
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe('runEvaluation startup', () => {
  it.each([
    {
      name: 'invalid judge repeats',
      args: ['--judge-repeats', '0'],
      env: {},
      code: 1,
      stream: 'error',
      message: 'ask-eval: --judge-repeats must be an integer from 1 to 10, got "0"',
    },
    {
      name: 'missing selection',
      args: ['--only'],
      env: {},
      code: 1,
      stream: 'error',
      message:
        'ask-eval: --only needs at least one id: a corpus item id or a calibration case id, comma separated',
    },
    {
      name: 'unknown selection',
      args: ['--only=nonexistent-item'],
      env: {},
      code: 1,
      stream: 'error',
      message:
        'ask-eval: --only: unknown id(s): nonexistent-item. Use a corpus item id or a calibration case id',
    },
    {
      name: 'missing gateway credential locally',
      args: [],
      env: {},
      code: 0,
      stream: 'log',
      message:
        'ai-eval skipped: no AI Gateway credential (AI_GATEWAY_API_KEY or VERCEL_OIDC_TOKEN)',
    },
    {
      name: 'missing gateway credential in CI',
      args: [],
      env: { CI: 'true' },
      code: 1,
      stream: 'error',
      message:
        'ai-eval: AI_GATEWAY_API_KEY or VERCEL_OIDC_TOKEN is required in CI but not set, aborting',
    },
  ])(
    'exits before calibration or feature calls for $name',
    async ({ args, env, code, stream, message }) => {
      process.argv = ['node', 'runner.ts', ...args];
      const runCalibration = vi
        .spyOn(calibration, 'runCalibration')
        .mockRejectedValue(new Error('Unexpected calibration during startup'));
      const exit = vi.spyOn(process, 'exit').mockImplementation(() => {
        throw exited;
      });
      const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const post = vi.fn(async () => {
        throw new Error('Unexpected feature request during startup');
      });

      await expect(runEvaluation({ env: { NODE_ENV: 'test', ...env }, post })).rejects.toBe(exited);

      expect(exit.mock.calls).toEqual([[code]]);
      expect(log.mock.calls).toEqual(stream === 'log' ? [[message]] : []);
      expect(error.mock.calls).toEqual(stream === 'error' ? [[message]] : []);
      expect(warn).not.toHaveBeenCalled();
      expect(runCalibration).not.toHaveBeenCalled();
      expect(post).not.toHaveBeenCalled();
    },
  );
});
