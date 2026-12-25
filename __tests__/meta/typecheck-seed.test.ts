import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const SUBPROCESS_TEST_TIMEOUT_MS = 40_000;

const TSC = join(process.cwd(), 'node_modules', '.bin', 'tsc');
const DIAGNOSTIC = /^(\S+?)\(\d+,\d+\): error (TS\d+): (.*)$/gm;

const SEEDS = {
  'strict.ts': 'export function double(value) {\n  return value * 2;\n}\n',
  'unchecked-index.ts':
    'export function first(values: number[]): number {\n  return values[0];\n}\n',
  'exact-optional.ts': 'export const options: { label?: string } = { label: undefined };\n',
};

function compile(files: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), 'typecheck-seed-'));
  for (const [name, source] of Object.entries(files)) writeFileSync(join(dir, name), source);
  writeFileSync(
    join(dir, 'tsconfig.json'),
    JSON.stringify({
      extends: join(process.cwd(), 'tsconfig.json'),
      compilerOptions: { incremental: false, types: [] },
      include: ['*.ts'],
      exclude: [],
    }),
  );
  const { status, stdout } = spawnSync(TSC, ['--noEmit', '--pretty', 'false', '-p', '.'], {
    cwd: dir,
    encoding: 'utf8',
  });
  rmSync(dir, { recursive: true });
  const diagnostics = [...stdout.matchAll(DIAGNOSTIC)]
    .map(([, file = '', code = '', message = '']) => ({ file, code, message }))
    .sort((a, b) => a.file.localeCompare(b.file));
  return { status, diagnostics };
}

describe('the repository tsconfig', { timeout: SUBPROCESS_TEST_TIMEOUT_MS }, () => {
  it('reports one violation for each of the three seeded flags', () => {
    const { status, diagnostics } = compile(SEEDS);

    expect(status).not.toBe(0);
    expect(diagnostics).toEqual([
      {
        file: 'exact-optional.ts',
        code: 'TS2375',
        message: expect.stringContaining("'exactOptionalPropertyTypes: true'"),
      },
      {
        file: 'strict.ts',
        code: 'TS7006',
        message: "Parameter 'value' implicitly has an 'any' type.",
      },
      {
        file: 'unchecked-index.ts',
        code: 'TS2322',
        message: "Type 'number | undefined' is not assignable to type 'number'.",
      },
    ]);
  });
});
