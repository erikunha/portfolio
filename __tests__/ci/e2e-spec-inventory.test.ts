import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { E2E_SPEC_FLOOR, listE2eSpecs } from '@/__tests__/helpers/e2e-specs';

const ROOT = path.resolve(__dirname, '../..');

describe('e2e spec inventory', () => {
  it('lists every spec under tests/e2e at any depth, never fewer than the floor', () => {
    const specs = listE2eSpecs(ROOT);
    expect(
      specs.length,
      'a reader that lists fewer specs than exist checks fewer and passes; lower E2E_SPEC_FLOOR only when a spec is deleted on purpose',
    ).toBeGreaterThanOrEqual(E2E_SPEC_FLOOR);
  });

  it('holds the floor at the count the repo has today', () => {
    expect(E2E_SPEC_FLOOR).toBe(174);
  });
});
