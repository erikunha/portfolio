import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fakeBinary, runGate } from '@/__tests__/helpers/gate-command';
import {
  assessReport,
  canaryVerdict,
  type MutationReport,
  type MutationReportMutant,
} from '@/scripts/gates/check-mutation-kills.ts';
import { CANARY_FILE, CANARY_REPORT_ENV } from '@/scripts/gates/stryker-canary.config.mjs';
import strykerConfig from '@/stryker.config.mjs';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;

const TARGET = 'lib/target.ts';
const OTHER = 'lib/other.ts';
const covered = ['0', '1'];
const RUNNER_OK = { status: 0, output: '' };

const killed: MutationReportMutant = { status: 'Killed', coveredBy: covered, testsCompleted: 1 };
const timedOut: MutationReportMutant = { status: 'Timeout', coveredBy: covered, testsCompleted: 1 };
const survived: MutationReportMutant = {
  status: 'Survived',
  coveredBy: covered,
  testsCompleted: 1,
};
const blind: MutationReportMutant = { status: 'Survived', coveredBy: covered, testsCompleted: 0 };

function files(byFile: Record<string, MutationReportMutant[]>): MutationReport {
  return {
    files: Object.fromEntries(Object.entries(byFile).map(([file, mutants]) => [file, { mutants }])),
  };
}

const repeat = (mutant: MutationReportMutant, count: number) =>
  Array.from({ length: count }, () => mutant);

describe('canary verdict on a mutation report', () => {
  it('passes when an assertion killed a mutant of the target file', () => {
    const verdict = assessReport(files({ [TARGET]: [killed, survived] }), {
      requireKillIn: TARGET,
    });
    expect(verdict).toEqual({ ok: true, reason: `1 of 2 mutants of ${TARGET} Killed` });
  });

  it('fails a target whose only detections are Timeouts, since a hang proves no assertion fired', () => {
    const verdict = assessReport(files({ [TARGET]: [timedOut, timedOut] }), {
      requireKillIn: TARGET,
    });
    expect(verdict.ok).toBe(false);
    expect(verdict.reason).toContain(`no mutant of ${TARGET} was Killed`);
  });

  it('fails when the only Killed mutant lives in another file', () => {
    const verdict = assessReport(files({ [OTHER]: [killed], [TARGET]: [timedOut, survived] }), {
      requireKillIn: TARGET,
    });
    expect(verdict.ok).toBe(false);
    expect(verdict.reason).toContain(`no mutant of ${TARGET} was Killed`);
  });

  it('fails a report with zero mutants', () => {
    const verdict = assessReport(files({}), { requireKillIn: TARGET });
    expect(verdict.ok).toBe(false);
    expect(verdict.reason).toContain('zero scoreable mutants');
  });

  it('fails a covered survivor that ran zero tests even beside a Killed mutant of the target', () => {
    const verdict = assessReport(files({ [TARGET]: [killed, blind] }), { requireKillIn: TARGET });
    expect(verdict.ok).toBe(false);
    expect(verdict.reason).toContain('survived without a single test running');
  });
});

describe('weekly score keeps Killed and Timeout as detections', () => {
  const floor = strykerConfig.thresholds.break;

  it('passes a Timeout-only report without a target', () => {
    expect(assessReport(files({ [TARGET]: [timedOut] }))).toEqual({
      ok: true,
      reason: '1 of 1 scoreable mutants killed',
    });
  });

  it('scores Killed plus Timeout against the break floor', () => {
    const atFloor = [...repeat(killed, floor - 1), timedOut, ...repeat(survived, 100 - floor)];
    expect(assessReport(files({ [TARGET]: atFloor }), { breakThreshold: floor }).ok).toBe(true);
    const underFloor = [...repeat(killed, floor - 2), timedOut, ...repeat(survived, 101 - floor)];
    const verdict = assessReport(files({ [TARGET]: underFloor }), { breakThreshold: floor });
    expect(verdict.ok).toBe(false);
    expect(verdict.reason).toContain(`below the ${floor}% break threshold`);
  });
});

describe('canary exit codes separate the runner, the report and the verdict', () => {
  it('exits 0 when the target has a Killed mutant', () => {
    const report = JSON.stringify(files({ [TARGET]: [killed] }));
    expect(canaryVerdict(report, RUNNER_OK, TARGET)).toEqual({
      code: 0,
      message: `${TARGET}: 1 of 1 mutants of ${TARGET} Killed`,
    });
  });

  it('exits 1 as a blind runner when the target only timed out', () => {
    const report = JSON.stringify(files({ [TARGET]: [timedOut] }));
    const result = canaryVerdict(report, RUNNER_OK, TARGET);
    expect(result.code).toBe(1);
    expect(result.message).toContain(`no mutant of ${TARGET} was Killed`);
  });

  it('exits 2 as an infra error when the runner wrote no report', () => {
    const result = canaryVerdict(null, { status: 1, output: 'stryker crashed' }, TARGET);
    expect(result.code).toBe(2);
    expect(result.message).toContain('Stryker wrote no report (exit 1): stryker crashed');
  });

  it('exits 2 as an infra error when the report is not JSON', () => {
    const result = canaryVerdict('{"files": {', RUNNER_OK, TARGET);
    expect(result.code).toBe(2);
    expect(result.message).toContain('the report is corrupted');
  });

  it.each(['[]', '{"files": 3}', 'null'])(
    'exits 2 as an infra error when the JSON %s is not a mutation report',
    (text) => {
      const result = canaryVerdict(text, RUNNER_OK, TARGET);
      expect(result.code).toBe(2);
      expect(result.message).toContain('the report has no files object');
    },
  );
});

describe('the command the mutation canary gate runs', {
  timeout: SUBPROCESS_TEST_TIMEOUT_MS,
}, () => {
  function canary(mutant: MutationReportMutant) {
    const root = mkdtempSync(join(tmpdir(), 'mutation-canary-'));
    const report = JSON.stringify(files({ [CANARY_FILE]: [mutant] }));
    fakeBinary(
      root,
      'pnpm',
      `require('node:fs').writeFileSync(process.env.${CANARY_REPORT_ENV}, ${JSON.stringify(report)});\n`,
    );
    const result = runGate('mutation-canary', { cwd: root, binaries: root });
    rmSync(root, { recursive: true, force: true });
    return result;
  }

  it('exits 1 when the runner kills no mutant of the canary file', () => {
    const { status, output } = canary(timedOut);

    expect(output).toContain('BLIND RUNNER');
    expect(status).toBe(1);
  });

  it('exits 0 when it kills one', () => {
    const { status, output } = canary(killed);

    expect(status, output).toBe(0);
  });
});
