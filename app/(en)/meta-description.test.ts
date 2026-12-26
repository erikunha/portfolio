import { describe, expect, it, vi } from 'vitest';
import { HEADLINE_TITLE } from '@/content/profile-title';

vi.mock('next/font/local', () => ({
  default: () => ({ variable: '--font-mock', className: 'mock' }),
}));

describe('homepage meta description', () => {
  it('is <= 160 chars so Google does not truncate before the value terms', async () => {
    const { metadata } = await import('@/app/(en)/layout');
    const desc = String(metadata.description ?? '');
    expect(desc.length).toBeLessThanOrEqual(160);
    expect(desc.length).toBeGreaterThan(0);
  });

  it('leads with the headline title', async () => {
    const { metadata } = await import('@/app/(en)/layout');
    expect(String(metadata.description)).toMatch(new RegExp(`^${HEADLINE_TITLE}, `));
  });
});
