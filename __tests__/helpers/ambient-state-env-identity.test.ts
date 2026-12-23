import { describe, expect, it } from 'vitest';
import {
  captureAmbientState,
  diffAmbientState,
  restoreAmbientState,
} from '@/tests/mocks/ambient-state';

describe('a test that replaces process.env', () => {
  it('is named, and the original object is put back', () => {
    const original = process.env;
    const before = captureAmbientState();

    process.env = { ...original };
    const leaks = diffAmbientState(before);
    restoreAmbientState(before);
    const restored = process.env;
    process.env = original;

    expect(leaks).toEqual(['process.env replaced']);
    expect(restored).toBe(original);
  });
});
