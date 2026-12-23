import { describe, expect, it } from 'vitest';
import strykerConfig from '@/stryker.config.mjs';

const config = strykerConfig as Record<string, unknown>;

describe('stryker incremental config of a local run', () => {
  it('enables incremental mode', () => {
    expect(config.incremental).toBe(true);
  });

  it('pins incrementalFile to the repo-root path the gitignore names', () => {
    expect(config.incrementalFile).toBe('.stryker-incremental.json');
  });
});
