import { afterEach, expect, it, vi } from 'vitest';
import { describeCalibrationFailure, runCalibration } from '@/evals/ask/calibration';
import * as repeats from '@/evals/ask/judge-repeats';

const options = { model: 'local' };
const gold = {
  id: 'example',
  prompt: 'Question',
  expect: 'Answer',
  canonicalAnswer: 'Answer',
  humanVerdict: false,
};
const verdict = { pass: false, reason: 'incomplete', inputTokens: 10, outputTokens: 5 };

afterEach(() => {
  vi.restoreAllMocks();
});

it('bills cache reads and writes across repeats while scoring only the first verdict', async () => {
  const judge = vi
    .spyOn(repeats, 'judgeRepeated')
    .mockResolvedValue([
      { ...verdict, cacheReadTokens: 3, cacheWriteTokens: 7 },
      { ...verdict, pass: true, cacheReadTokens: 2, cacheWriteTokens: 1 },
      verdict,
    ]);
  const result = await runCalibration([gold, { ...gold, id: 'other', kind: 'factual' }], {
    ...options,
    repeats: 3,
  });
  expect(judge.mock.calls.map(([item]) => item.kind)).toEqual(['calibration', 'factual']);
  expect(result).toMatchObject({
    judgeInputTokens: 60,
    judgeOutputTokens: 30,
    judgeCacheReadTokens: 10,
    judgeCacheWriteTokens: 16,
    trueNegatives: 2,
    tnr: 1,
    tpr: 0,
    passed: true,
  });
  expect(result.cases[0]).not.toHaveProperty('kind');
  expect(result.cases[1]).toMatchObject({ kind: 'factual', repeatVerdicts: [false, true, false] });
});

it('identifies a missing verdict by case id', async () => {
  vi.spyOn(repeats, 'judgeRepeated').mockResolvedValue([]);
  await expect(runCalibration([gold], options)).rejects.toThrow(
    'judge returned no verdict for "example"',
  );
});

it('reports zero rates and both failed criteria for an empty sample', async () => {
  const result = await runCalibration([], options);
  expect(result).toMatchObject({
    agreement: 0,
    tnr: 0,
    tpr: 0,
    passed: false,
    agreementPassed: false,
    tnrPassed: false,
  });
  expect(describeCalibrationFailure(result)).toBe(
    'agreement 0.0% (min 85.0%); true-negative rate 0.0% over 0 negative gold cases (min 91.7%): the judge passes answers labelled as failing',
  );
});

it('accepts exactly 17 agreements in 20 cases with 11 correct negatives in 12', async () => {
  const items = Array.from({ length: 20 }, (_, i) => ({
    ...gold,
    id: String(i),
    humanVerdict: i >= 12,
  }));
  vi.spyOn(repeats, 'judgeRepeated').mockImplementation(async ({ id }) => [
    { ...verdict, pass: Number(id) === 0 || Number(id) >= 14 },
  ]);
  const result = await runCalibration(items, options);
  expect(result).toMatchObject({
    agreement: 0.85,
    tnr: 0.9167,
    tpr: 0.75,
    truePositives: 6,
    trueNegatives: 11,
    passed: true,
  });
  expect(result.cases[0]).not.toHaveProperty('repeatVerdicts');
});
