import { describe, expect, it, vi } from 'vitest';
import { rootMetadata } from '@/app/_composition/RootShell';
import { buildPageMetadata } from '@/app/_lib/build-metadata';
import EnNotFound, { metadata as enMetadata } from '@/app/(en)/[...missing]/not-found';
import PtNotFound, { metadata as ptMetadata } from '@/app/(pt)/pt/[...missing]/not-found';

vi.mock('next/font/local', () => ({
  default: () => ({ variable: '--font-mock', className: 'mock' }),
}));

describe('404 head', () => {
  it('keeps robots out of the root metadata that every not-found page inherits', () => {
    expect(rootMetadata).not.toHaveProperty('robots');
  });

  it('gives real routes index, follow through buildPageMetadata', () => {
    const metadata = buildPageMetadata({
      title: 't',
      description: 'd',
      canonical: 'https://example.test/x',
      ogLocale: 'en_US',
    });
    expect(metadata.robots).toMatchObject({ index: true, follow: true });
  });

  it.each([
    ['en', enMetadata],
    ['pt', ptMetadata],
  ])(
    '%s not-found metadata adds no robots tag, because Next already emits noindex for a 404',
    (_locale, metadata) => {
      expect(metadata).not.toHaveProperty('robots');
    },
  );

  it.each([
    ['en', enMetadata],
    ['pt', ptMetadata],
  ])('%s not-found metadata cancels the inherited canonical', (_locale, metadata) => {
    expect(metadata.alternates?.canonical).toBeNull();
  });

  it('keeps both pages as components', () => {
    expect(typeof EnNotFound).toBe('function');
    expect(typeof PtNotFound).toBe('function');
  });
});
