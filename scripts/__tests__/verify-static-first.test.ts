import { describe, expect, it } from 'vitest';
import {
  exitCodeFor,
  parseVerifyArgs,
  renderReport,
  runSteps,
  STATIC_ONLY_NOTICE,
  SUITE_STEP_ID,
  stepsFor,
  VERIFY_STEPS,
} from '../ci/verify';
import { GATES } from '../gates/manifest';

const CONCURRENCY = 4;
const FAILING = 'check:comments';

const runWith = async (failing?: string) => {
  const started: string[] = [];
  const outcomes = await runSteps(VERIFY_STEPS, {
    concurrency: CONCURRENCY,
    execute: async ({ id }) => {
      started.push(id);
      return id === failing ? { code: 1, output: 'one prose comment' } : { code: 0, output: '' };
    },
  });
  return { started, outcomes };
};

describe('the local gate runs the static checks before the unit suite', () => {
  it('starts the suite last, once every static check has passed', async () => {
    const { started, outcomes } = await runWith();
    expect(started.at(-1)).toBe(SUITE_STEP_ID);
    expect(started).toHaveLength(VERIFY_STEPS.length);
    expect(exitCodeFor(outcomes)).toBe(0);
  });

  it.each(VERIFY_STEPS.filter(({ id }) => id !== SUITE_STEP_ID).map(({ id }) => id))(
    'reports the suite as skipped and fails when %s fails',
    async (id) => {
      const { started, outcomes } = await runWith(id);
      expect(started).toHaveLength(VERIFY_STEPS.length - 1);
      expect(outcomes.find((outcome) => outcome.id === SUITE_STEP_ID)?.verdict).toBe('skipped');
      expect(exitCodeFor(outcomes)).toBe(1);
    },
  );

  it('prints the next step the manifest records for the failed gate', async () => {
    const { outcomes } = await runWith(FAILING);
    const remediation = GATES.find(({ id }) => id === FAILING)?.remediation;
    expect(remediation).toBeTruthy();
    expect(renderReport(outcomes)).toContain(`next: ${remediation}`);
  });
});

describe('pnpm verify --static', () => {
  it('selects every step but the suite, and the default run selects them all', () => {
    const ids = VERIFY_STEPS.map(({ id }) => id);
    expect(stepsFor(parseVerifyArgs(['--static'], {})).map(({ id }) => id)).toEqual(
      ids.filter((id) => id !== SUITE_STEP_ID),
    );
    expect(stepsFor(parseVerifyArgs([], {})).map(({ id }) => id)).toEqual(ids);
  });

  it('says the suite did not run and the push is not cleared', async () => {
    const steps = stepsFor(parseVerifyArgs(['--static'], {}));
    const outcomes = await runSteps(steps, {
      concurrency: CONCURRENCY,
      execute: async () => ({ code: 0, output: '' }),
    });
    expect(renderReport(outcomes)).toContain(STATIC_ONLY_NOTICE);
    expect(STATIC_ONLY_NOTICE).toMatch(/not run/);
  });
});
