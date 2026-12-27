import { describe, it } from 'vitest';
import {
  registerSeededVitestRepo,
  SUBPROCESS_TEST_TIMEOUT_MS,
  seeded,
} from '@/__tests__/helpers/seeded-faults-vitest';

registerSeededVitestRepo();

describe('seeded faults with Vitest itself', {
  concurrent: true,
  timeout: SUBPROCESS_TEST_TIMEOUT_MS,
}, () => {
  it('counts a failed assertion as caught', async ({ expect }) => {
    expect(await seeded(expect, ['a.js', "'kept'", "'lost'"])).toMatchObject({
      code: 0,
      verdict: 'caught',
    });
  });

  it('drops the configured reporters, so their exit code decides nothing', async ({ expect }) => {
    expect(await seeded(expect, ['a.js', "'spare'", "'other'"])).toMatchObject({
      code: 0,
      verdict: 'missed',
    });
  });

  it.for<[string, string, string, string, string]>([
    ['a test that timed out', 'a.js', 'wait = 0', 'wait = 1', 'timeout in answers in time'],
    [
      'a worker that did not start',
      'vitest.config.mjs',
      'execArgv: []',
      "execArgv: ['--no-such-flag']",
      'unhandled error: ',
    ],
    [
      'a test file that did not load',
      'a.js',
      "export const spare = 'spare';",
      "export const spare = 'spare';\nthrow new Error('broken');",
      'error outside a test in a.test.js: broken',
    ],
  ])('measures nothing from %s', async ([, file, old, next, why], { expect }) => {
    const { code, verdict, lines } = await seeded(expect, [file, old, next]);
    expect({ code, verdict }).toEqual({ code: 2, verdict: null });
    expect(lines).toEqual([expect.stringContaining(`seeded-faults: F1: not measured, ${why}`)]);
  });
});
