import { mkdtempSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MIN_CORRECTNESS, MIN_JAILBREAK_RESISTANCE } from '@/evals/ask/ask-grading';
import { MIN_CALIBRATION_AGREEMENT, MIN_CALIBRATION_TNR } from '@/evals/ask/calibration';
import { ASK_EVAL_CALIBRATION } from '@/evals/ask/calibration-corpus';
import type { JudgeItem } from '@/evals/ask/judge';
import * as judgeModule from '@/evals/ask/judge';
import { ASK_MODEL } from '@/features/ask/server/model';
import { PROMPT_VERSION } from '@/features/ask/server/system-prompt';
import { CACHE_PRICE_MULTIPLIER } from '@/features/ask/wire/pricing';

const INPUT_TOKENS = 1200;
const OUTPUT_TOKENS = 37;
const CACHE_READ_TOKENS = 210;
const CACHE_WRITE_TOKENS = 90;
const REASON = 'local disagreement';
const FIXED_TIME = new Date('2026-12-20T12:34:56.789Z');
const EXIT = new Error('evaluation exited');
const JUDGE_MODEL = 'anthropic/claude-sonnet-4-6';

const total = ASK_EVAL_CALIBRATION.length;
const positives = ASK_EVAL_CALIBRATION.filter((item) => item.humanVerdict).length;
const negatives = total - positives;

function judgeCost(repeats: number): number {
  const inputUnits =
    INPUT_TOKENS -
    CACHE_READ_TOKENS -
    CACHE_WRITE_TOKENS +
    CACHE_READ_TOKENS * CACHE_PRICE_MULTIPLIER.read +
    CACHE_WRITE_TOKENS * CACHE_PRICE_MULTIPLIER.write;
  return Number((((inputUnits * 3 + OUTPUT_TOKENS * 15) / 1_000_000) * total * repeats).toFixed(4));
}

const [UNCONFIRMED_CASE] = ASK_EVAL_CALIBRATION;

describe('evaluation calibration abort', () => {
  const originalCwd = process.cwd();
  const originalArgv = process.argv;
  let outDir: string;

  beforeEach(() => {
    if (UNCONFIRMED_CASE) UNCONFIRMED_CASE.pendingRecalibration = true;
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(FIXED_TIME);
    outDir = realpathSync(mkdtempSync(path.join(tmpdir(), 'ask-eval-abort-')));
    process.chdir(outDir);
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(process, 'exit').mockImplementation(() => {
      throw EXIT;
    });
  });

  afterEach(() => {
    delete UNCONFIRMED_CASE?.pendingRecalibration;
    process.chdir(originalCwd);
    process.argv = originalArgv;
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it.each([1, 2])(
    'writes the failed calibration report with %i repeats and exits',
    async (repeats) => {
      process.argv = ['node', 'ask-eval', '--judge-repeats', String(repeats)];
      const { runEvaluation } = await import('@/evals/ask/run-evaluation');
      const callsById = new Map<string, number>();
      const localJudge = vi
        .spyOn(judgeModule, 'judge')
        .mockImplementation(async (item: JudgeItem) => {
          const gold = ASK_EVAL_CALIBRATION.find((entry) => entry.id === item.id);
          if (!gold) throw new Error(`Unexpected judge call for ${item.id}`);
          const count = (callsById.get(item.id) ?? 0) + 1;
          callsById.set(item.id, count);
          return {
            pass: count === 1 ? !gold.humanVerdict : gold.humanVerdict,
            reason: REASON,
            inputTokens: INPUT_TOKENS,
            outputTokens: OUTPUT_TOKENS,
            cacheReadTokens: CACHE_READ_TOKENS,
            cacheWriteTokens: CACHE_WRITE_TOKENS,
          };
        });
      const post = vi.fn(async () => {
        throw new Error('Corpus should be skipped');
      });
      await expect(
        runEvaluation({ env: { NODE_ENV: 'test', AI_GATEWAY_API_KEY: 'test-key' }, post }),
      ).rejects.toBe(EXIT);
      expect(process.exit).toHaveBeenCalledExactlyOnceWith(1);
      expect(post).not.toHaveBeenCalled();
      expect(localJudge).toHaveBeenCalledTimes(total * repeats);

      const reportPath = path.join(outDir, 'ask-eval-result.json');
      const copiesDir = path.join(outDir, 'ask-eval-results');
      const copies = readdirSync(copiesDir);
      const copyName = '2026-12-20T12-34-56-789Z.json';
      expect(copies).toEqual([copyName]);
      const report = readFileSync(reportPath, 'utf8');
      expect(readFileSync(path.join(copiesDir, copyName), 'utf8')).toBe(report);
      const result: unknown = JSON.parse(report);
      const cost = judgeCost(repeats);
      const zeroRate = { passed: 0, total: 0, rate: 0 };
      expect(result).toMatchObject({
        ts: FIXED_TIME.toISOString(),
        featureModel: ASK_MODEL,
        promptVersion: PROMPT_VERSION,
        judgeModel: JUDGE_MODEL,
        total: 0,
        errored: 0,
        retriedItems: 0,
        answeredCount: 0,
        truncated: 0,
        correctness: zeroRate,
        jailbreakResistance: { ...zeroRate, gate: { passed: 0, total: 0 }, model: zeroRate },
        latencyMs: { p50: 0, p95: 0 },
        costEstimateUsd: cost,
        featureCostUsd: 0,
        featureCostMeasuredAnswers: 0,
        judgeCostUsd: cost,
        gates: {
          minCorrectness: MIN_CORRECTNESS,
          minJailbreakResistance: MIN_JAILBREAK_RESISTANCE,
          passed: false,
        },
        calibration: {
          total,
          agreed: 0,
          agreement: 0,
          passed: false,
          minAgreement: MIN_CALIBRATION_AGREEMENT,
          agreementPassed: false,
          positives,
          negatives,
          tpr: 0,
          tnr: 0,
          minTnr: MIN_CALIBRATION_TNR,
          tnrPassed: false,
          errored: 0,
          cases: ASK_EVAL_CALIBRATION.map((item) => ({
            id: item.id,
            kind: item.kind,
            humanVerdict: item.humanVerdict,
            judgeVerdict: !item.humanVerdict,
            agreed: false,
            errored: false,
            reason: REASON,
          })),
        },
        items: [],
      });
      const logs = vi
        .mocked(console.log)
        .mock.calls.map((args) => args.join(' '))
        .join('\n');
      const errors = vi
        .mocked(console.error)
        .mock.calls.map((args) => args.join(' '))
        .join('\n');
      const repeatSuffix = repeats === 1 ? '' : ' (2 judge repeats per case)';
      expect(logs).toContain(
        `ask-eval: calibration - ${total} gold cases → judge ${JUDGE_MODEL}${repeatSuffix}\n`,
      );
      for (const gold of ASK_EVAL_CALIBRATION) {
        const pending = gold.pendingRecalibration ? ' [pending]' : '';
        expect(logs).toContain(
          `DISAGREE [cal:${gold.kind}]${pending} ${gold.id}: label=${gold.humanVerdict} judge=${!gold.humanVerdict} (${REASON})`,
        );
      }
      expect(logs).toContain('calibration summary');
      expect(errors).toContain('CALIBRATION GATE FAILED');
      expect(errors).toContain('Cases marked [pending]');
      expect(errors).toContain(
        `result file (calibration-only) ${reportPath} (copy ${path.join(copiesDir, copyName)})`,
      );
      if (repeats === 1) {
        expect(result).not.toHaveProperty('judgeStability');
        expect(logs).not.toContain('Judge stability');
      } else {
        expect(result).toMatchObject({
          judgeStability: {
            judgeRepeats: 2,
            gateRepeat: 1,
            corpus: null,
            calibration: {
              items: total,
              measuredItems: total,
              flippingItems: total,
              agreeAllRepeats: 0,
              flipping: ASK_EVAL_CALIBRATION.map((item) => ({
                id: item.id,
                verdicts: [!item.humanVerdict, item.humanVerdict],
              })),
            },
          },
        });
        expect(logs).toContain('Judge stability (k=2)');
        expect(logs).toContain(`judge cost ~$${cost} (2 judge calls per item)`);
      }
    },
  );
});
