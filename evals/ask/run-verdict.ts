import { CALIBRATION_ERROR_FRACTION_LIMIT } from '@/evals/ask/calibration';
import type { CalibrationResult } from '@/evals/ask/types';

export type ReportLine = { stream: 'log' | 'warn' | 'error'; text: string };

export type Decision = { lines: ReportLine[]; exitCode: number };

const EXIT_OK = 0;
const EXIT_FAILURE = 1;

export const log = (text: string): ReportLine => ({ stream: 'log', text });
const warn = (text: string): ReportLine => ({ stream: 'warn', text });
export const error = (text: string): ReportLine => ({ stream: 'error', text });

export function decideStartup(input: {
  preflightError: string | null;
  hasGatewayCredential: boolean;
  ci: boolean;
}): Decision | null {
  if (input.preflightError) {
    return { lines: [error(`ask-eval: ${input.preflightError}`)], exitCode: EXIT_FAILURE };
  }
  if (input.hasGatewayCredential) return null;
  if (input.ci) {
    return {
      lines: [
        error(
          'ai-eval: AI_GATEWAY_API_KEY or VERCEL_OIDC_TOKEN is required in CI but not set, aborting',
        ),
      ],
      exitCode: EXIT_FAILURE,
    };
  }
  return {
    lines: [
      log('ai-eval skipped: no AI Gateway credential (AI_GATEWAY_API_KEY or VERCEL_OIDC_TOKEN)'),
    ],
    exitCode: EXIT_OK,
  };
}

export const calibrationErrorFraction = (
  calibration: Pick<CalibrationResult, 'errored' | 'total'>,
): number => (calibration.total > 0 ? calibration.errored / calibration.total : 0);

export const isCalibrationOutage = (errorFraction: number): boolean =>
  errorFraction > CALIBRATION_ERROR_FRACTION_LIMIT;

export const shouldAbortOnCalibration = (
  calibration: Pick<CalibrationResult, 'passed'>,
  filtered: boolean,
): boolean => !calibration.passed && !filtered;

export type ExitInput = {
  filtered: boolean;
  filteredNotice: string;
  gatesPassed: boolean;
  gateFailures: ReadonlyArray<{ detail: string }>;
  erroredItems: ReadonlyArray<{ kind: string; id: string; reason: string }>;
  calibrationErrored: number;
  publishError: string | null;
};

export function decideExit(input: ExitInput): Decision {
  const lines: ReportLine[] = [];
  const erroredCount = input.erroredItems.length;
  if (erroredCount > 0) {
    lines.push(
      warn(`\n${erroredCount} item(s) errored, the feature was not exercised for these:`),
      ...input.erroredItems.map((item) => warn(`  - [${item.kind}] ${item.id}: ${item.reason}`)),
    );
  }

  if (input.filtered) {
    lines.push(log(`\n${input.filteredNotice}`));
    if (erroredCount > 0 || input.calibrationErrored > 0) {
      lines.push(
        error(
          `\n${erroredCount + input.calibrationErrored} selected id(s) errored and were not measured`,
        ),
      );
      return { lines, exitCode: EXIT_FAILURE };
    }
    return { lines, exitCode: EXIT_OK };
  }

  if (!input.gatesPassed) {
    lines.push(
      error('\nGATE FAILED'),
      ...input.gateFailures.map((failure) => error(`  - ${failure.detail}`)),
    );
    return { lines, exitCode: EXIT_FAILURE };
  }
  if (input.publishError) return { lines, exitCode: EXIT_FAILURE };
  lines.push(log('\nGATE PASSED'));
  return { lines, exitCode: EXIT_OK };
}
