import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import desktop from '@/lighthouserc.json';
import mobile from '@/lighthouserc.mobile.json';

type Options = { maxNumericValue?: number; minScore?: number; aggregationMethod?: string };
type Assertion = string | [string, Options?];
type AssertBlock = {
  aggregationMethod?: string;
  assertMatrix?: unknown;
  assertions: Record<string, Assertion>;
};
type Config = { ci: { collect: { numberOfRuns: number }; assert: AssertBlock } };
type Report = {
  finalUrl: string;
  audits: Record<string, { score: number; numericValue: number }>;
  categories: Record<string, { score: number }>;
};
type Failure = { auditId: string; auditProperty?: string; level: string; name: string };
type AssertionEngine = {
  getAllAssertionResults: (options: AssertBlock, reports: Report[]) => Failure[];
};

const fromLighthouseCi = createRequire(
  createRequire(import.meta.url).resolve('@lhci/cli/package.json'),
);
const { getAllAssertionResults } = fromLighthouseCi(
  '@lhci/utils/src/assertions.js',
) as AssertionEngine;

const RUNS_PER_URL = 3;
const CATEGORY_PREFIX = 'categories:';
const URL_UNDER_TEST = 'http://localhost:3000/';

const profiles = [
  { name: 'desktop', config: desktop as unknown as Config },
  { name: 'mobile', config: mobile as unknown as Config },
];

const errorOptions = (config: Config): [string, Options][] =>
  Object.entries(config.ci.assert.assertions).flatMap(([id, entry]) =>
    Array.isArray(entry) && entry[0] === 'error' ? [[id, entry[1] ?? {}]] : [],
  );

const metricReport = (audit: string, numericValue: number): Report => ({
  finalUrl: URL_UNDER_TEST,
  audits: { [audit]: { score: 1, numericValue } },
  categories: {},
});

const categoryReport = (category: string, score: number): Report => ({
  finalUrl: URL_UNDER_TEST,
  audits: {},
  categories: { [category]: { score } },
});

describe.each(profiles)('the $name Lighthouse verdict', ({ config }) => {
  const ceilings = errorOptions(config).flatMap(([id, { maxNumericValue }]) =>
    maxNumericValue === undefined ? [] : [{ id, limit: maxNumericValue }],
  );
  const floors = errorOptions(config).flatMap(([id, { minScore }]) =>
    id.startsWith(CATEGORY_PREFIX) && minScore !== undefined
      ? [{ category: id.slice(CATEGORY_PREFIX.length), limit: minScore }]
      : [],
  );

  const failuresOfMetric = (audit: string, values: number[]): Failure[] =>
    getAllAssertionResults(
      config.ci.assert,
      values.map((value) => metricReport(audit, value)),
    ).filter((result) => result.auditId === audit);

  const failuresOfCategory = (category: string, scores: number[]): Failure[] =>
    getAllAssertionResults(
      config.ci.assert,
      scores.map((score) => categoryReport(category, score)),
    ).filter((result) => result.auditId === 'categories' && result.auditProperty === category);

  it('collects three runs and judges their median, with no assertion choosing another way', () => {
    expect(config.ci.collect.numberOfRuns).toBe(RUNS_PER_URL);
    expect(config.ci.assert.aggregationMethod).toBe('median');
    expect(config.ci.assert.assertMatrix).toBeUndefined();
    expect(errorOptions(config).filter(([, options]) => options.aggregationMethod)).toEqual([]);
  });

  it.each(ceilings)('fails $id when two of three runs are over $limit', ({ id, limit }) => {
    expect(failuresOfMetric(id, [limit * 2, limit / 2, limit * 2])).toEqual([
      expect.objectContaining({ level: 'error', name: 'maxNumericValue' }),
    ]);
  });

  it.each(ceilings)('passes $id when one of three runs is over $limit', ({ id, limit }) => {
    expect(failuresOfMetric(id, [limit * 2, limit / 2, limit / 2])).toEqual([]);
  });

  it.each(floors)(
    'fails the $category score when two of three runs are under $limit',
    ({ category, limit }) => {
      expect(failuresOfCategory(category, [limit / 2, 1, limit / 2])).toEqual([
        expect.objectContaining({ level: 'error', name: 'minScore' }),
      ]);
    },
  );

  it.each(floors)(
    'passes the $category score when one of three runs is under $limit',
    ({ category, limit }) => {
      expect(failuresOfCategory(category, [limit / 2, 1, 1])).toEqual([]);
    },
  );
});
