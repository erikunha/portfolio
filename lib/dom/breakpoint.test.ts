import { describe, expect, it } from 'vitest';
import { MOBILE_BREAKPOINT_PX } from '@/lib/dom/breakpoint';

describe('MOBILE_BREAKPOINT_PX', () => {
  it('equals 768', () => {
    expect(MOBILE_BREAKPOINT_PX).toBe(768);
  });
});
