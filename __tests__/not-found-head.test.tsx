import { describe, expect, it } from 'vitest';
import EnNotFound, { metadata as enMetadata } from '@/app/(en)/[...missing]/not-found';
import PtNotFound, { metadata as ptMetadata } from '@/app/(pt)/pt/[...missing]/not-found';

describe('404 head', () => {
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
