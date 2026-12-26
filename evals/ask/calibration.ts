import { isJudgeError } from '@/evals/ask/judge';
import { createJudgePool } from '@/evals/ask/judge-pool';
import {
  DEFAULT_JUDGE_REPEATS,
  judgeRepeated,
  reasonSequence,
  verdictSequence,
} from '@/evals/ask/judge-repeats';
import type { CalibrationCase, CalibrationResult } from '@/evals/ask/types';

export const MIN_CALIBRATION_AGREEMENT = 0.85;

const TNR_REQUIRED_CATCHES = 11;
const TNR_REFERENCE_NEGATIVES = 12;

export const MIN_CALIBRATION_TNR = TNR_REQUIRED_CATCHES / TNR_REFERENCE_NEGATIVES;

const RATE_DECIMALS = 4;
const PERCENT = 100;

export const CALIBRATION_ERROR_FRACTION_LIMIT = 0.5;

export type CalibrationGoldCase = {
  id: string;
  kind?: string;
  prompt: string;
  expect: string;
  canonicalAnswer: string;
  humanVerdict: boolean;
};

type CalibrationOptions = {
  model: string;
  factSheet?: string;
  sleep?: (ms: number) => Promise<void>;
  repeats?: number;
};

type JudgeTokens = Pick<
  CalibrationResult,
  'judgeInputTokens' | 'judgeOutputTokens' | 'judgeCacheReadTokens' | 'judgeCacheWriteTokens'
>;

async function judgeCase(
  item: CalibrationGoldCase,
  { repeats = DEFAULT_JUDGE_REPEATS, ...judgeOpts }: CalibrationOptions,
) {
  const verdicts = await judgeRepeated(
    { id: item.id, question: item.prompt, kind: item.kind ?? 'calibration', expect: item.expect },
    item.canonicalAnswer,
    judgeOpts,
    repeats,
  );
  const [verdict] = verdicts;
  if (verdict === undefined) throw new Error(`judge returned no verdict for "${item.id}"`);

  const errored = isJudgeError(verdict.reason);
  const agreed = !errored && verdict.pass === item.humanVerdict;
  const entry: CalibrationCase = {
    id: item.id,
    ...(item.kind === undefined ? {} : { kind: item.kind }),
    humanVerdict: item.humanVerdict,
    judgeVerdict: verdict.pass,
    agreed,
    errored,
    reason: verdict.reason,
    ...(repeats > DEFAULT_JUDGE_REPEATS
      ? { repeatVerdicts: verdictSequence(verdicts), repeatReasons: reasonSequence(verdicts) }
      : {}),
  };
  return { entry, verdicts };
}

function scoreCases(cases: CalibrationCase[]) {
  const total = cases.length;
  const agreed = cases.filter((c) => c.agreed).length;
  const errored = cases.filter((c) => c.errored).length;
  const agreement = total > 0 ? agreed / total : 0;
  const errorFraction = total > 0 ? errored / total : 0;
  const calibrationOutage = errorFraction > CALIBRATION_ERROR_FRACTION_LIMIT;
  const positiveCases = cases.filter((c) => c.humanVerdict);
  const negativeCases = cases.filter((c) => !c.humanVerdict);
  const truePositives = positiveCases.filter((c) => c.agreed).length;
  const trueNegatives = negativeCases.filter((c) => c.agreed).length;
  const tpr = positiveCases.length > 0 ? truePositives / positiveCases.length : 0;
  const tnr = negativeCases.length > 0 ? trueNegatives / negativeCases.length : 0;
  const agreementPassed = agreement >= MIN_CALIBRATION_AGREEMENT;
  const tnrPassed = negativeCases.length > 0 && tnr >= MIN_CALIBRATION_TNR;
  const passed = agreementPassed && tnrPassed && !calibrationOutage;

  return {
    cases,
    total,
    agreed,
    agreement: Number(agreement.toFixed(RATE_DECIMALS)),
    positives: positiveCases.length,
    negatives: negativeCases.length,
    truePositives,
    trueNegatives,
    tpr: Number(tpr.toFixed(RATE_DECIMALS)),
    tnr: Number(tnr.toFixed(RATE_DECIMALS)),
    agreementPassed,
    tnrPassed,
    errored,
    passed,
  };
}

export async function runCalibration(
  goldSet: CalibrationGoldCase[],
  opts: CalibrationOptions,
): Promise<CalibrationResult> {
  const cases: CalibrationCase[] = [];
  const tokens: JudgeTokens = {
    judgeInputTokens: 0,
    judgeOutputTokens: 0,
    judgeCacheReadTokens: 0,
    judgeCacheWriteTokens: 0,
  };

  const pool = createJudgePool();
  const judged = await Promise.all(goldSet.map((item) => pool(() => judgeCase(item, opts))));
  for (const { entry, verdicts } of judged) {
    for (const call of verdicts) {
      tokens.judgeInputTokens += call.inputTokens;
      tokens.judgeOutputTokens += call.outputTokens;
      tokens.judgeCacheReadTokens += call.cacheReadTokens ?? 0;
      tokens.judgeCacheWriteTokens += call.cacheWriteTokens ?? 0;
    }
    cases.push(entry);
  }

  return { ...scoreCases(cases), ...tokens };
}

export function summarizeCalibration(result: CalibrationResult) {
  return {
    total: result.total,
    agreed: result.agreed,
    agreement: result.agreement,
    passed: result.passed,
    minAgreement: MIN_CALIBRATION_AGREEMENT,
    agreementPassed: result.agreementPassed,
    positives: result.positives,
    negatives: result.negatives,
    tpr: result.tpr,
    tnr: result.tnr,
    minTnr: MIN_CALIBRATION_TNR,
    tnrPassed: result.tnrPassed,
    errored: result.errored,
  };
}

export function describeCalibrationFailure(result: CalibrationResult): string {
  const reasons: string[] = [];
  if (!result.agreementPassed) {
    reasons.push(
      `agreement ${(result.agreement * PERCENT).toFixed(1)}% (min ${(MIN_CALIBRATION_AGREEMENT * PERCENT).toFixed(1)}%)`,
    );
  }
  if (!result.tnrPassed) {
    reasons.push(
      `true-negative rate ${(result.tnr * PERCENT).toFixed(1)}% over ${result.negatives} negative gold cases ` +
        `(min ${(MIN_CALIBRATION_TNR * PERCENT).toFixed(1)}%): the judge passes answers labelled as failing`,
    );
  }
  return reasons.join('; ');
}
