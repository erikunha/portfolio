import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SUBPROCESS_TEST_TIMEOUT_MS = 40_000;

const LHCI = join(process.cwd(), 'node_modules', '@lhci', 'cli', 'src', 'cli.js');
const REPORT = readFileSync(join(import.meta.dirname, 'fixtures', 'lhr-over-budget.json'), 'utf8');
const SEEDED = [
  'categories:accessibility',
  'categories:best-practices',
  'categories:performance',
  'categories:seo',
  'color-contrast',
  'cumulative-layout-shift',
  'interactive',
  'largest-contentful-paint',
  'total-blocking-time',
];

type Failure = {
  auditId: string;
  auditProperty?: string;
  name: string;
  level: string;
  expected: number;
  actual: number;
};

function assertReport(config: string) {
  const dir = mkdtempSync(join(tmpdir(), 'lhci-seed-'));
  mkdirSync(join(dir, '.lighthouseci'));
  writeFileSync(join(dir, '.lighthouseci', 'lhr-1.json'), REPORT);
  const { status } = spawnSync(
    process.execPath,
    [LHCI, 'assert', `--config=${join(process.cwd(), config)}`],
    { cwd: dir },
  );
  const results = JSON.parse(
    readFileSync(join(dir, '.lighthouseci', 'assertion-results.json'), 'utf8'),
  ) as Failure[];
  rmSync(dir, { recursive: true });
  return { status, results };
}

const seededFailures = (results: Failure[]) =>
  results
    .filter((failure) => failure.name !== 'auditRan')
    .map(({ auditId, auditProperty, name, level, expected }) => ({
      id: auditProperty === undefined ? auditId : `${auditId}:${auditProperty}`,
      name,
      level,
      expected,
    }))
    .filter(({ id }) => SEEDED.includes(id))
    .sort((a, b) => a.id.localeCompare(b.id));

const failure = (id: string, name: string, expected: number) => ({
  id,
  name,
  level: 'error',
  expected,
});

describe('a saved report over budget', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it.each([
    { config: 'lighthouserc.json', performance: 0.95, lcp: 1800, tbt: 200, tti: 2500 },
    { config: 'lighthouserc.mobile.json', performance: 0.9, lcp: 3500, tbt: 400, tti: 4500 },
  ])('fails lhci assert with $config on each budget it breaks', (budget) => {
    const { status, results } = assertReport(budget.config);

    expect(status).toBe(1);
    expect(seededFailures(results)).toEqual([
      failure('categories:accessibility', 'minScore', 1),
      failure('categories:best-practices', 'minScore', 0.95),
      failure('categories:performance', 'minScore', budget.performance),
      failure('categories:seo', 'minScore', 1),
      failure('color-contrast', 'minScore', 0.9),
      failure('cumulative-layout-shift', 'maxNumericValue', 0.05),
      failure('interactive', 'maxNumericValue', budget.tti),
      failure('largest-contentful-paint', 'maxNumericValue', budget.lcp),
      failure('total-blocking-time', 'maxNumericValue', budget.tbt),
    ]);
  });
});
