import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runGate } from '@/__tests__/helpers/gate-command';
import { checkRatchet, EXIT, measureCounts } from '../gates/check-ratchet';
import { fixtureGaps } from '../gates/manifest';
import { RATCHET_FILE } from '../gates/ratchet';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;
const FIRE_EVENT = 'fireEvent';

let root = '';

function write(file: string, body: string): void {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), body);
}

function commit(counts: Record<string, number>): void {
  write(RATCHET_FILE, JSON.stringify({ counts, gates: [], retired: [] }));
}

function track(): void {
  execFileSync('git', ['add', '-A'], { cwd: root });
}

async function run(): Promise<{ code: number; lines: string[] }> {
  track();
  const lines: string[] = [];
  const code = await checkRatchet(root, (line) => lines.push(line));
  return { code, lines };
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'ratchet-'));
  write('lib/up.ts', "import { b } from '@/components/b';\nexport const a = b;\n");
  write('components/b.ts', 'export const b = 1;\n');
  write('biome.json', '{}');
  execFileSync('git', ['init', '-q'], { cwd: root });
  track();
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('check:ratchet', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it('passes when every measured count equals its committed count', async () => {
    commit(await measureCounts(root));
    const { code, lines } = await run();
    expect(code).toBe(EXIT.OK);
    expect(lines).toContain('boundaries/kernel-up: 1');
    expect(lines).toContain(`gate-fixture-gaps: ${fixtureGaps()}`);
  });

  it('fails a seeded fireEvent import in a unit test', async () => {
    commit(await measureCounts(root));
    write(
      'lib/press.test.ts',
      `import { ${FIRE_EVENT} } from '@testing-library/react';\nexport const press = ${FIRE_EVENT};\n`,
    );
    track();
    const { code, lines } = await run();
    expect(code).toBe(EXIT.FAILED);
    expect(lines.join('\n')).toContain('unit/fireevent-files');
  });

  it('fails a seeded unnamed number in production code and ignores one in a test', async () => {
    commit(await measureCounts(root));
    write('lib/area.ts', 'export const area = (r: number): number => r * r * 3.14159;\n');
    write('lib/area.test.ts', 'export const sample = 2.71828 * 2;\n');
    const { code, lines } = await run();
    expect(code).toBe(EXIT.FAILED);
    expect(lines).toContain(
      'ratchet: biome/noMagicNumbers: 1 is above the committed 0; a count may only fall',
    );
  });

  it('fails a seeded prose comment in a test file above the committed count', async () => {
    write('lib/b.test.ts', "import { it } from 'vitest';\nit('x', () => undefined);\n");
    commit(await measureCounts(root));
    write('lib/b.test.ts', "import { it } from 'vitest';\n// a note\nit('x', () => undefined);\n");
    const { code, lines } = await run();
    expect(code).toBe(EXIT.FAILED);
    expect(lines).toContain(
      'ratchet: comments/tests: 1 is above the committed 0; a count may only fall',
    );
  });

  it('fails a seeded boundary edge above the committed count', async () => {
    commit(await measureCounts(root));
    write('lib/second.ts', "import { b } from '@/components/b';\nexport const c = b;\n");
    const { code, lines } = await run();
    expect(code).toBe(EXIT.FAILED);
    expect(lines).toContain(
      'ratchet: boundaries/kernel-up: 2 is above the committed 1; a count may only fall',
    );
  });

  it('fails until a count that fell is lowered in the committed file', async () => {
    commit({ ...(await measureCounts(root)), 'boundaries/kernel-up': 3 });
    const { code, lines } = await run();
    expect(code).toBe(EXIT.FAILED);
    expect(lines).toContain(
      'ratchet: boundaries/kernel-up: 1 is below the committed 3; lower it to 1',
    );
  });
});

describe('the command check:ratchet runs', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  const check = () => runGate('check:ratchet', { cwd: root });

  it('exits 1 on a count that rose above the committed one, and 0 on a held one', async () => {
    commit(await measureCounts(root));
    track();
    expect(check().status).toBe(0);

    write('lib/second.ts', "import { b } from '@/components/b';\nexport const c = b;\n");
    track();
    const { status, output } = check();

    expect(output).toContain('boundaries/kernel-up: 2 is above the committed 1');
    expect(status).toBe(1);
  });
});
