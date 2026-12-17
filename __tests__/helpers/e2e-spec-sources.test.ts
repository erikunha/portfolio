import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { readE2eSpecs } from './e2e-spec-sources';

const roots: string[] = [];

function repo(files: Record<string, string>): string {
  const root = mkdtempSync(path.join(tmpdir(), 'e2e-spec-sources-'));
  roots.push(root);
  for (const [rel, source] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    writeFileSync(path.join(root, rel), source);
  }
  return root;
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('readE2eSpecs', () => {
  it('reads specs flat and in subfolders, keyed as the Playwright listing keys them', () => {
    const root = repo({
      'tests/e2e/a.spec.ts': 'flat',
      'tests/e2e/journeys/b.spec.ts': 'nested',
      'tests/e2e/layout/deep/c.spec.ts': 'deeper',
    });
    expect(readE2eSpecs(root)).toEqual([
      { file: 'tests/e2e/a.spec.ts', key: 'e2e/a.spec.ts', source: 'flat' },
      { file: 'tests/e2e/journeys/b.spec.ts', key: 'e2e/journeys/b.spec.ts', source: 'nested' },
      {
        file: 'tests/e2e/layout/deep/c.spec.ts',
        key: 'e2e/layout/deep/c.spec.ts',
        source: 'deeper',
      },
    ]);
  });
});
