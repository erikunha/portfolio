import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { profilePresentation } from '@/content/profile';
import {
  SITE_HTML_LANG,
  SITE_LOCALE,
  SITE_OG_LOCALE,
  type SiteLocale,
} from '@/content/site-locale';

vi.mock('next/font/local', () => ({ default: () => ({ variable: 'font-var' }) }));
vi.mock('@/features/motion/ui/GlobalMotion', () => ({ GlobalMotion: () => null }));
vi.mock('@/components/NoscriptBar', () => ({
  NoscriptBar: ({ locale }: { locale: string }) => <i data-noscript-locale={locale} />,
}));

const LAYOUTS: Record<SiteLocale, () => Promise<typeof import('@/app/(en)/layout')>> = {
  [SITE_LOCALE.en]: () => import('@/app/(en)/layout'),
  [SITE_LOCALE.pt]: () => import('@/app/(pt)/layout'),
};

describe('root layouts', () => {
  for (const locale of Object.values(SITE_LOCALE)) {
    it(`the ${locale} root layout declares <html lang="${SITE_HTML_LANG[locale]}"> and its own chrome locale`, async () => {
      const { default: RootLayout } = await LAYOUTS[locale]();
      const html = renderToStaticMarkup(<RootLayout>body</RootLayout>);
      expect(
        html.startsWith(`<html lang="${SITE_HTML_LANG[locale]}"`),
        'the root <html> of each locale group must carry that locale lang, the one place the document language is set',
      ).toBe(true);
      expect(html).toContain(`data-noscript-locale="${locale}"`);
      expect(html).toContain('<body');
      expect(html).toContain('body</body>');
    });
  }

  it.each(Object.values(SITE_LOCALE))(
    'the %s root layout publishes the metadata of its own language',
    async (locale) => {
      const { metadata } = await LAYOUTS[locale]();
      expect(metadata?.openGraph).toMatchObject({ locale: SITE_OG_LOCALE[locale] });
      expect(metadata?.description).toBe(profilePresentation[locale].metaDescription);
    },
  );
});
