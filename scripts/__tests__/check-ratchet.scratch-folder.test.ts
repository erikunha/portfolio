import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { measureCounts } from '../gates/check-ratchet';

const SUBPROCESS_TEST_TIMEOUT_MS = 60_000;

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'ratchet-scratch-'));
  mkdirSync(join(root, 'temporary'));
  mkdirSync(join(root, 'lib'));
  writeFileSync(join(root, 'biome.json'), '{}');
  writeFileSync(join(root, 'lib/one.ts'), 'export const one = 1;\n');
  vi.stubEnv('TMPDIR', join(root, 'temporary'));
});

afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

it(
  'leaves the temporary folder empty when a count in process fails while Biome runs',
  async () => {
    await expect(measureCounts(root)).rejects.toThrow('not a git repository');
    expect(readdirSync(join(root, 'temporary'))).toEqual([]);
  },
  SUBPROCESS_TEST_TIMEOUT_MS,
);
