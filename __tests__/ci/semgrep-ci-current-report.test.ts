import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { run } from '@/scripts/gates/check-semgrep-baseline.ts';

interface Workflow {
  jobs: Record<string, { steps: { name?: string; if?: string }[] }>;
}

const ci = parse(readFileSync(`${process.cwd()}/.github/workflows/ci.yml`, 'utf8')) as Workflow;

describe('ci.yml semgrep uploads only the report of this run', () => {
  it('skips the semgrep upload when the baseline step never ran', () => {
    const upload = ci.jobs.semgrep?.steps.find((s) => s.name === 'Upload SARIF to code-scanning');
    expect(upload?.if).toContain("steps.semgrep-baseline.conclusion != 'skipped'");
  });

  it('removes an earlier semgrep report before a run that stops short of scanning', () => {
    const dir = mkdtempSync(join(tmpdir(), 'semgrep-stale-'));
    try {
      const sarif = join(dir, 'semgrep.sarif');
      writeFileSync(sarif, 'stale');
      run({
        argv: ['--sarif', sarif],
        readText: () => 'not json',
        exit: () => undefined,
        err: () => undefined,
      });
      expect(existsSync(sarif)).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
