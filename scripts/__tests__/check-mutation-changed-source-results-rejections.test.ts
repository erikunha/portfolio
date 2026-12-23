import { afterEach, expect, it } from 'vitest';
import {
  arithmetic,
  cleanupFixtures,
  expectUnpublished,
  fixture,
  timeout,
} from './fixtures/mutation-changed-source-results-harness.ts';

afterEach(cleanupFixtures);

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
