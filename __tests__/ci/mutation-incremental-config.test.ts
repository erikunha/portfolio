import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import strykerConfig from '@/stryker.config.mjs';

const config = strykerConfig as Record<string, unknown>;
const wf = readFileSync(`${process.cwd()}/.github/workflows/mutation.yml`, 'utf8');

describe('stryker incremental config', () => {
  it('enables incremental mode', () => {
    expect(config.incremental).toBe(true);
  });

  it('pins incrementalFile to the repo-root path the cache + gitignore reference', () => {
    expect(config.incrementalFile).toBe('.stryker-incremental.json');
  });
});

describe('mutation.yml caches the incremental file of each shard', () => {
  const cacheSha = '55cc8345863c7cc4c66a329aec7e433d2d1c52a9 # v6.1.0';

  it('restores and saves through SHA-pinned actions/cache steps', () => {
    expect(wf).toContain(`actions/cache/restore@${cacheSha}`);
    expect(wf).toContain(`actions/cache/save@${cacheSha}`);
  });

  it('keys the file by shard and run so each run saves a newer one', () => {
    expect(wf).toContain('path: .stryker-incremental.json');
    expect(wf).toMatch(
      /key:\s*stryker-incremental-shard-\$\{\{\s*matrix\.shard\s*\}\}-\$\{\{\s*github\.run_id\s*\}\}/,
    );
    expect(wf).toMatch(
      /restore-keys:\s*\|\s*\n\s*stryker-incremental-shard-\$\{\{\s*matrix\.shard\s*\}\}-/,
    );
  });

  it('places the restore before the mutation run', () => {
    const restoreIdx = wf.indexOf('actions/cache/restore@');
    const runIdx = wf.indexOf('name: Run mutation tests on the shard');
    expect(restoreIdx).toBeGreaterThanOrEqual(0);
    expect(runIdx).toBeGreaterThan(restoreIdx);
  });
});

describe('mutation.yml measures every mutant again once a month and on a manual run', () => {
  const monthly = '0 4 1 * *';

  it('schedules the monthly run', () => {
    expect(wf).toContain(`- cron: "${monthly}"`);
  });

  it('passes --force to Stryker on that schedule and on a manual full run', () => {
    expect(wf).toContain(
      `FORCE_FLAG: \${{ (github.event.schedule == '${monthly}' || github.event_name == 'workflow_dispatch') && '--force' || '' }}`,
    );
    expect(wf).toContain(
      `stryker run scripts/gates/stryker-shard.config.mjs \${FORCE_FLAG:+"$FORCE_FLAG"}`,
    );
  });
});
