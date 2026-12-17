import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import {
  arithmetic,
  cleanupFixtures,
  expectUnpublished,
  fixture,
  readReportKeys,
  timeout,
} from './fixtures/mutation-changed-source-results-harness.ts';

afterEach(cleanupFixtures);

it('instruments a literal brace filename without selecting its siblings', { timeout }, async () => {
  const file = 'lib/with{a,b}.ts';
  const result = await fixture({
    changed: [file],
    siblings: ['lib/witha.ts', 'lib/withb.ts', 'lib/with{a+b}.ts', 'lib/with{a-b}.ts'],
    tested: file,
  });
  expect(result.code, result.stderr).toBe(0);
  expect(result.stdout).toContain(`${file} 100.0% (2/2)`);
  expect(result.summary).toContain(`| ${file} | 100.0% | 2/2 |`);
  expect(readReportKeys(result.artifact)).toEqual([file]);
  expect(readFileSync(join(result.artifact ?? '', 'mutation-report.html'), 'utf8')).toContain(
    '<!DOCTYPE html>',
  );
});

it('withholds native scores and paths when a report is rejected', { timeout }, async () => {
  const result = await fixture({ changed: [arithmetic], mode: 'missing-html' });
  expectUnpublished(result);
  expect(result.stderr).toContain('mutation-report.html must be a nonempty regular file');
});

it('keeps rejected report payloads out of public output', { timeout }, async () => {
  const result = await fixture({ changed: [arithmetic], tested: arithmetic, mode: 'invalid-json' });
  expectUnpublished(result);
  expect(result.stderr).toContain('mutation-report.json');
});

it('does not start Stryker for an empty selection', { timeout }, async () => {
  const result = await fixture({ changed: [], siblings: [arithmetic] });
  expect(result.code, result.stderr).toBe(0);
  expect(result.started).toBe(false);
  expect(result.summary).toContain('nothing to mutate');
  expect(result.output).toBe('');
  expect(readdirSync(result.reports)).toEqual([]);
});

it('publishes a native declaration-only report with no score', { timeout }, async () => {
  const result = await fixture({ changed: ['lib/operands.d.ts'], declaration: true });
  expect(result.code, result.stderr).toBe(0);
  expect(result.started).toBe(true);
  expect(result.summary).toContain('no scoreable mutants');
  expect(readReportKeys(result.artifact)).toEqual([]);
});
