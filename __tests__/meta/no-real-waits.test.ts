import { describe, expect, it } from 'vitest';
import { GATES } from '@/scripts/gates/manifest';
import ratchet from '@/scripts/gates/ratchet.json';

describe('unit wait policy', () => {
  it('holds real sleeps and extended timeouts at zero through the blocking ratchet gate', () => {
    expect(ratchet.counts['unit/real-wait-files']).toBe(0);
    expect(GATES.find(({ id }) => id === 'check:ratchet')).toMatchObject({
      runner: 'verify',
      blocking: true,
    });
  });
});
