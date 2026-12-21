import { within } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DesignSystemOpinion } from '@/app/(en)/design-system/_components/DesignSystemOpinion';
import { hottestTakes } from '@/content/hottest-takes';
import { SITE_LOCALE } from '@/content/site-locale';

describe('design-system opinion', () => {
  afterEach(() => {
    vi.doUnmock('@/content/hottest-takes');
    vi.resetModules();
  });

  it('renders the DS take under the opinion-07 anchor with its tag and text', () => {
    const container = document.createElement('div');
    container.innerHTML = renderToStaticMarkup(<DesignSystemOpinion />);
    const block = container.querySelector('#opinion-07');
    expect(block).not.toBeNull();
    expect(
      within(block as HTMLElement).getByRole('heading', {
        level: 2,
        name: 'Opinion 07: design systems',
      }),
    ).toBeTruthy();
    expect(within(block as HTMLElement).getByText('DS')).toBeTruthy();
    expect(block?.textContent).toContain(
      'Framework-agnostic design systems lose unless the contract is shipping, not theory.',
    );
    expect(block?.textContent).toContain('Stencil at Betsson worked because');
  });

  it('derives the heading number and anchor id from the take num', async () => {
    vi.resetModules();
    vi.doMock('@/content/hottest-takes', async (importOriginal) => {
      const actual = await importOriginal<typeof import('@/content/hottest-takes')>();
      return {
        ...actual,
        designSystemTake: (locale: import('@/content/site-locale').SiteLocale) => {
          const take = actual.designSystemTake(locale);
          return take && { ...take, num: '12.' };
        },
      };
    });
    const { DesignSystemOpinion: Renumbered } = await import(
      '@/app/(en)/design-system/_components/DesignSystemOpinion'
    );
    const container = document.createElement('div');
    container.innerHTML = renderToStaticMarkup(<Renumbered />);
    const block = container.querySelector('#opinion-12');
    expect(block).not.toBeNull();
    expect(
      within(block as HTMLElement).getByRole('heading', {
        level: 2,
        name: 'Opinion 12: design systems',
      }),
    ).toBeTruthy();
  });

  it('keeps no docs-placement take without a render path', () => {
    const docs = hottestTakes[SITE_LOCALE.en].filter((take) => take.placement === 'docs');
    expect(docs.map((take) => take.category)).toEqual(['DS']);
  });
});
