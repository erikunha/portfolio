import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;

const LEDGER = readFileSync('docs/policy-test-ledger.md', 'utf8');
const COMMAND = /```sh\n([\s\S]*?)\\\n\s*\| wc -l\n```/.exec(LEDGER)?.[1] ?? '';
const ROWS = [
  ...LEDGER.matchAll(/^\| `([^`]+\.test\.\w+)` \| .*? \| ([^|]+) \| [^|]+ \| [^|]+ \|$/gm),
].map(([, file = '', outcome = '']) => ({ file, outcome }));
const OUTCOME_COUNTS = [...LEDGER.matchAll(/^\| ([^|`]+) \| (\d+) \|$/gm)].map(
  ([, outcome = '', files]) => [outcome, Number(files)],
);

const listed = (): string[] =>
  execFileSync('bash', ['-c', COMMAND], { encoding: 'utf8' }).trim().split('\n').sort();

const count = (outcome: string): number => ROWS.filter((row) => row.outcome === outcome).length;

describe('the policy test ledger', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it('has one row for each file its command finds', () => {
    expect(ROWS.map((row) => row.file).sort()).toEqual(listed());
  });

  it('states the number of rows and of each outcome', () => {
    const outcomes = [...new Set(ROWS.map((row) => row.outcome))];
    expect(LEDGER).toContain(`It prints ${ROWS.length},`);
    expect(Object.fromEntries(OUTCOME_COUNTS)).toEqual({
      ...Object.fromEntries(outcomes.map((outcome) => [outcome, count(outcome)])),
      total: ROWS.length,
    });
  });
});
