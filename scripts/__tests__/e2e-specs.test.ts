import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { E2E_SPEC_ROOT, listE2eSpecs } from '../lib/e2e-specs';

const roots: string[] = [];

function repo(files: string[]): string {
  const root = mkdtempSync(join(tmpdir(), 'e2e-specs-'));
  roots.push(root);
  for (const rel of files) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), '');
  }
  return root;
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('listE2eSpecs', () => {
  it('roots at tests/e2e', () => {
    expect(E2E_SPEC_ROOT).toBe('tests/e2e');
  });

  it('finds specs flat and at any depth, as repo paths', () => {
    const root = repo([
      'tests/e2e/a.spec.ts',
      'tests/e2e/journeys/b.spec.ts',
      'tests/e2e/layout/deep/c.spec.ts',
    ]);
    expect(listE2eSpecs(root)).toEqual([
      'tests/e2e/a.spec.ts',
      'tests/e2e/journeys/b.spec.ts',
      'tests/e2e/layout/deep/c.spec.ts',
    ]);
  });

  it('leaves out helpers, snapshots, fixtures and non-spec files', () => {
    const root = repo([
      'tests/e2e/a.spec.ts',
      'tests/e2e/_helpers/geometry.ts',
      'tests/e2e/a.spec.ts-snapshots/home.png',
      'tests/e2e/fixtures/links-feed.json',
      'tests/e2e/layout/notes.md',
      'tests/visual/v.spec.ts',
    ]);
    expect(listE2eSpecs(root)).toEqual(['tests/e2e/a.spec.ts']);
  });

  it('throws when tests/e2e does not exist, so a wrong root never lists nothing', () => {
    expect(() => listE2eSpecs(repo([]))).toThrow(/tests\/e2e/);
  });
});
