import { readdirSync } from 'node:fs';
import { afterEach, expect, it } from 'vitest';
import {
  cleanupFixtures,
  fixture,
  receiptWriter,
  reportFiles,
  sourcePath,
} from './fixtures/mutation-changed-outcomes-harness.ts';

afterEach(cleanupFixtures);

it('requires regular populated report files before publishing', { timeout: 15_000 }, async () => {
  const project = fixture({ runner: receiptWriter });
  for (const malformed of ['html-missing', 'html-empty', 'html-directory', 'json-link']) {
    const result = await project.run(malformed, { FIXTURE_REPORT: malformed });
    expect(
      { code: result.code, artifact: result.artifact },
      `${malformed}: ${result.stderr}`,
    ).toEqual({ code: 2, artifact: undefined });
    expect(result.summary).toContain('could not be verified');
    expect(result.summary).not.toContain('| File | Score');
    expect(readdirSync(project.reports)).toEqual([]);
  }
});

it('selects the files matched by the common Stryker configuration', {
  timeout: 30_000,
}, async () => {
  const project = fixture({
    extras: [
      'lib/.example.ts',
      'lib/.internal/thing.ts',
      'lib/backslash\\.hidden.ts',
      'lib/value.TS',
      'lib/index.ts',
      'lib/extra.spec.ts',
      'lib/extra.test.ts',
    ],
  });
  const baseline = await project.runBase();
  expect(baseline.code, baseline.stderr || baseline.stdout).toBe(0);
  expect(reportFiles(project.cwd)).toEqual([sourcePath]);
  const result = await project.run('config');
  expect(result.code, result.stderr || result.stdout).toBe(0);
  expect(result.stdout).toContain(`mutating 1 file(s): ${sourcePath}`);
  expect(reportFiles(result.artifact)).toEqual([sourcePath]);
});
