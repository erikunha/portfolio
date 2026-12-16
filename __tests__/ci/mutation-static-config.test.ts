import { describe, expect, it } from 'vitest';
import strykerConfig from '@/stryker.config.mjs';

const config = strykerConfig as Record<string, unknown>;

describe('stryker static mutants', () => {
  it('ignores the mutants that only run while a file loads, because each one reruns the whole suite', () => {
    expect(config.ignoreStatic).toBe(true);
  });
});
