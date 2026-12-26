import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fakeBinary, runGate } from '@/__tests__/helpers/gate-command';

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

const autorunThatOnlyAsserts = `const { spawnSync } = require('node:child_process');
const [command, flag = '--config=lighthouserc.json'] = process.argv.slice(2);
if (command !== 'autorun') process.exit(2);
const config = ${JSON.stringify(`--config=${process.cwd()}/`)} + flag.slice('--config='.length);
process.exit(spawnSync(process.execPath, [${JSON.stringify(LHCI)}, 'assert', config]).status ?? 2);
`;

function assertReport(gate: string) {
  const dir = mkdtempSync(join(tmpdir(), 'lhci-seed-'));
  mkdirSync(join(dir, '.lighthouseci'));
  writeFileSync(join(dir, '.lighthouseci', 'lhr-1.json'), REPORT);
  fakeBinary(dir, 'lhci', autorunThatOnlyAsserts);
  const { status } = runGate(gate, { cwd: dir, binaries: dir });
  const written = join(dir, '.lighthouseci', 'assertion-results.json');
  const results: Failure[] = existsSync(written) ? JSON.parse(readFileSync(written, 'utf8')) : [];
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
    { gate: 'lhci-desktop', performance: 0.95, lcp: 1800, tbt: 200, tti: 2500 },
    { gate: 'lhci-mobile', performance: 0.9, lcp: 3500, tbt: 400, tti: 4500 },
  ])('$gate exits 1 on each budget the report breaks', (budget) => {
    const { status, results } = assertReport(budget.gate);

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
