import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import {
  cleanupFixtures,
  fixture,
  fixtureEntries,
  read,
  receiptWriter,
  reportFiles,
  SUBPROCESS_TEST_TIMEOUT_MS,
  sourcePath,
} from './fixtures/mutation-changed-outcomes-harness.ts';

afterEach(cleanupFixtures);

it('rejects a covered survivor with no completed tests', {
  timeout: SUBPROCESS_TEST_TIMEOUT_MS,
}, async () => {
  const project = fixture({ runner: receiptWriter });
  const result = await project.run('blind', { FIXTURE_BLIND: '1' });
  expect({ code: result.code, artifact: result.artifact }, result.stderr).toEqual({
    code: 2,
    artifact: undefined,
  });
  expect(result.summary).toContain('without a single test running');
  expect(result.summary).not.toContain('| File | Score');
  expect(readdirSync(project.reports)).toEqual([]);
  expect(readdirSync(project.cwd).sort()).toEqual(fixtureEntries);
});

it('publishes a verified zero percent score', { timeout: 30_000 }, async () => {
  const project = fixture({ weak: true });
  const result = await project.run('weak');
  expect(result.code, result.stderr || result.stdout).toBe(1);
  expect(result.summary).toContain(`| ${sourcePath} | 0.0% | 0/2 |`);
  expect(result.summary).toContain('Survived ArithmeticOperator');
  expect(reportFiles(result.artifact)).toEqual([sourcePath]);
  expect(read(join(result.artifact ?? '', 'mutation-report.html'))).toContain('<!DOCTYPE html>');
});
