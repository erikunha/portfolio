import '@/app/globals.css';
import { Analytics } from '@vercel/analytics/next';
import type { Metadata, Viewport } from 'next';
import localFont from 'next/font/local';
import { Suspense } from 'react';
import { getThemeColors } from '@/app/(en)/design-system/_lib/theme-tokens';
import { NoscriptBar } from '@/components/NoscriptBar';
import {
  profile,
  profileMetaDescription,
  profilePageTitle,
  profilePresentation,
} from '@/content/profile';
import { ogImage, personSchemas, SITE_KEYWORDS, SITE_NAME, websiteNode } from '@/content/seo';
import { localizedPath, SITE_LOCALE, SITE_OG_LOCALE, type SiteLocale } from '@/content/site-locale';
import { social } from '@/content/social';
import { VitalsReporter } from '@/features/measured/ui/VitalsReporter';
import { GlobalMotion } from '@/features/motion/ui/GlobalMotion';
import { serializeJsonLd } from '@/lib/discovery/json-ld';
import { AfterActivation } from '@/lib/dom/prerender.client';
import { UNMARK_FAILED_ADDRESS_SCRIPT } from '@/lib/errors/failed-address';
import { MOTION_BOOTSTRAP_SCRIPT } from '@/lib/motion/motion-bootstrap';

const SURFACE_TOKEN = 'surface';
const COLOR_SCHEME = 'dark';

const mono = localFont({
  src: [
    { path: '../../public/fonts/jetbrains-mono-400.woff2', weight: '400', style: 'normal' },
    { path: '../../public/fonts/jetbrains-mono-700.woff2', weight: '700', style: 'normal' },
  ],
  variable: '--font-mono-src',
  display: 'swap',
  preload: true,
  adjustFontFallback: false,
  fallback: ['Courier New'],
});

const display = localFont({
  src: [{ path: '../../public/fonts/inter-900.woff2', weight: '900', style: 'normal' }],
  variable: '--font-display-src',
  display: 'swap',
  preload: false,
});

const rootCopy: Record<SiteLocale, { pageTitle: string; metaDescription: string }> = {
  [SITE_LOCALE.en]: { pageTitle: profilePageTitle, metaDescription: profileMetaDescription },
  [SITE_LOCALE.pt]: profilePresentation[SITE_LOCALE.pt],
};

const rootMetadataFor = (locale: SiteLocale): Metadata => {
  const { pageTitle, metaDescription } = rootCopy[locale];
  const url =
    locale === SITE_LOCALE.en ? social.site : `${social.site}${localizedPath(locale, '/')}`;
  const image = ogImage(pageTitle, locale);
  return {
    metadataBase: new URL(social.site),
    title: pageTitle,
    description: metaDescription,
    keywords: SITE_KEYWORDS,
    authors: [{ name: profile.fullName, url: social.site }],
    creator: profile.fullName,
    manifest: '/site.webmanifest',
    icons: {
      icon: [
        { url: '/favicon-16x16.png', sizes: '16x16', type: 'image/png' },
        { url: '/favicon-32x32.png', sizes: '32x32', type: 'image/png' },
      ],
      shortcut: '/favicon.ico',
      apple: '/apple-touch-icon.png',
      other: [
        { rel: 'icon', url: '/android-chrome-192x192.png', sizes: '192x192', type: 'image/png' },
        { rel: 'icon', url: '/android-chrome-512x512.png', sizes: '512x512', type: 'image/png' },
      ],
    },
    openGraph: {
      type: 'website',
      locale: SITE_OG_LOCALE[locale],
      alternateLocale: Object.values(SITE_OG_LOCALE).filter(
        (other) => other !== SITE_OG_LOCALE[locale],
      ),
      url,
      title: pageTitle,
      description: metaDescription,
      siteName: SITE_NAME,
      images: [image],
    },
    twitter: {
      card: 'summary_large_image',
      title: pageTitle,
      description: metaDescription,
      images: [image.url],
    },
  };
};

export const rootMetadataByLocale: Record<SiteLocale, Metadata> = {
  [SITE_LOCALE.en]: rootMetadataFor(SITE_LOCALE.en),
  [SITE_LOCALE.pt]: rootMetadataFor(SITE_LOCALE.pt),
};

export const rootMetadata = rootMetadataByLocale[SITE_LOCALE.en];

export const rootViewport: Viewport = {
  themeColor: getThemeColors()[SURFACE_TOKEN],
  colorScheme: COLOR_SCHEME,
};

const rootJsonLdFor = (locale: SiteLocale) => {
  const { '@context': jsonLdContext, ...personNode } = personSchemas[locale];
  return { '@context': jsonLdContext, '@graph': [personNode, websiteNode] };
};

export const rootJsonLd = rootJsonLdFor(SITE_LOCALE.en);

const rootJsonLdText: Record<SiteLocale, string> = {
  [SITE_LOCALE.en]: serializeJsonLd(rootJsonLd),
  [SITE_LOCALE.pt]: serializeJsonLd(rootJsonLdFor(SITE_LOCALE.pt)),
};

const initScript = `history.scrollRestoration="manual";window.scrollTo(0,0);${UNMARK_FAILED_ADDRESS_SCRIPT}${MOTION_BOOTSTRAP_SCRIPT}`;

export const ROOT_HTML_CLASS_NAME = `${mono.variable} ${display.variable}`;

export function RootShell({
  locale,
  children,
}: Readonly<{ locale: SiteLocale; children: React.ReactNode }>) {
  return (
    <body suppressHydrationWarning>
      <script type="application/ld+json">{rootJsonLdText[locale]}</script>
      <NoscriptBar locale={locale} />
      {/* biome-ignore lint/security/noDangerouslySetInnerHtml: initScript is a hardcoded build-time constant, no user input */}
      <script dangerouslySetInnerHTML={{ __html: initScript }} />
      <Suspense fallback={null}>
        <GlobalMotion />
      </Suspense>
      {children}
      <VitalsReporter />
      {process.env.VERCEL === '1' && (
        <AfterActivation>
          <Analytics />
        </AfterActivation>
      )}
    </body>
  );
}
