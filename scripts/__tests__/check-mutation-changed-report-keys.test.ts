import { afterEach, expect, it } from 'vitest';
import {
  cleanupFixtures,
  expectUnpublished,
  fixture,
  literalBackslash,
  readReportKeys,
  slashAlias,
  timeout,
} from './fixtures/mutation-changed-source-results-harness.ts';

afterEach(cleanupFixtures);

it('reports a unique native path using its exact Git filename', { timeout }, async () => {
  const result = await fixture({ changed: [literalBackslash] });
  expect(result.code, result.stderr).toBe(1);
  expect(result.stderr).toContain(`${literalBackslash} 0.0% (0/2)`);
  expect(result.stderr).toContain(`${literalBackslash}:1 Survived ArithmeticOperator -> a - b`);
  expect(result.summary).toContain(`| ${literalBackslash} | 0.0% | 0/2 |`);
  expect(readReportKeys(result.artifact)).toEqual([slashAlias]);
});

it('withholds scores when source paths share a native report key', { timeout }, async () => {
  const result = await fixture({ changed: [literalBackslash, slashAlias], tested: slashAlias });
  expectUnpublished(result);
  expect(result.stderr).toContain('share a native report key');
});

it('withholds scores when an unselected source shares a native report key', {
  timeout,
}, async () => {
  const result = await fixture({
    changed: [slashAlias],
    siblings: [literalBackslash],
    tested: slashAlias,
  });
  expectUnpublished(result);
  expect(result.stderr).toContain('share a native report key');
});
