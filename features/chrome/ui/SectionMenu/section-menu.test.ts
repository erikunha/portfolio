import { describe, expect, it } from 'vitest';
import { SECTION_REGISTRY } from '@/content/section-registry';

const PHONE_NAME_CELLS = 10;

describe('the phone name grid', () => {
  it('has a cell for every section in its two columns', () => {
    expect(SECTION_REGISTRY.length).toBeLessThanOrEqual(PHONE_NAME_CELLS);
  });
});
