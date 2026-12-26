import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;
const SCRIPT = join(process.cwd(), 'scripts/gates/check-no-dashes.ts');
const TSX = join(process.cwd(), 'node_modules/.bin/tsx');
const OURS = `${'<'.repeat(7)} HEAD`;
const BASE = `${'|'.repeat(7)} base`;
const THEIRS = `${'>'.repeat(7)} origin/main`;

function runOn(text: string) {
  const root = mkdtempSync(join(tmpdir(), 'conflict-markers-'));
  writeFileSync(join(root, 'guide.md'), text);
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['add', 'guide.md'], { cwd: root });
  const { status, stdout, stderr } = spawnSync(TSX, [SCRIPT, root], { encoding: 'utf8' });
  return { status, output: stdout + stderr };
}

describe('conflict markers in a tracked file', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it.each([
    ['our side', OURS],
    ['the base', BASE],
    ['their side', THEIRS],
  ])('refuses the marker of %s and names the line', (_side, marker) => {
    const { status, output } = runOn(`# Guide\n${marker}\ntext\n`);
    expect(status).toBe(1);
    expect(output).toContain('guide.md:2');
    expect(output).toContain('conflict marker');
  });

  it('accepts a heading underline, a quote and a marker inside a sentence', () => {
    const { status } = runOn(`Guide\n=======\n>>> quoted\nGit writes \`${OURS}\` there.\n`);
    expect(status).toBe(0);
  });
});
