import { describe, expect, it } from 'vitest';
import { unitSuiteCounts } from '@/scripts/gates/unit-suite-counts';

describe('unit wait policy', () => {
  it('runs the unit suite without real sleeps or extended timeouts', () => {
    expect(unitSuiteCounts(process.cwd())['unit/real-wait-files']).toBe(0);
  });
});
