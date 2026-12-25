import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ usePathname: () => '/' }));

import { SiteHome } from '@/app/_composition/SiteHome';
import CvPage from '@/app/(en)/cv/page';
import PtCvPage from '@/app/(pt)/pt/cv/page';
import {
  HEADLINE_TITLE,
  HEADLINE_TITLE_PT,
  PROFILE_TITLE,
  PROFILE_TITLE_PT,
} from '@/content/profile-title';
import { readingViews } from '@/content/reading-views';
import { PERSON_ID } from '@/content/seo';
import { SITE_HTML_LANG, SITE_LOCALE, type SiteLocale } from '@/content/site-locale';
import { social } from '@/content/social';
import { ProfilePageJsonLd } from '@/features/reading/ui/ProfilePageJsonLd';
import ledger from '@/lib/discovery/sitemap-lastmod.json';

const MAX_TITLE_LENGTH = 60;
const JSON_LD_SCRIPT = /<script type="application\/ld\+json">(.*?)<\/script>/gs;

const ISO_DATE_TIME_WITH_ZONE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:Z|[+-]\d{2}:\d{2})$/;

const ledgerDay = (route: string): string | undefined =>
  (ledger as Record<string, { lastModified: string }>)[route]?.lastModified;

const profilePageOf = (html: string) =>
  [...html.matchAll(JSON_LD_SCRIPT)]
    .map((match) => JSON.parse(match[1] ?? '{}'))
    .find((node) => node['@type'] === 'ProfilePage');

const homeProfilePage = (locale: SiteLocale) => {
  const shell = SiteHome({ locale }) as ReactElement<{ children: ReactElement[] }>;
  const node = shell.props.children.find((child) => child.type === ProfilePageJsonLd);
  return profilePageOf(renderToStaticMarkup(node as ReactElement));
};

const TITLES = {
  [SITE_LOCALE.en]: {
    cv: `Erik Cunha · CV · ${PROFILE_TITLE}`,
    summary: `Erik Cunha · 30s summary · ${HEADLINE_TITLE}`,
  },
  [SITE_LOCALE.pt]: {
    cv: `Erik Cunha · Currículo · ${PROFILE_TITLE_PT}`,
    summary: `Erik Cunha · Resumo de 30s · ${HEADLINE_TITLE_PT}`,
  },
};

describe('reading page titles carry the role from the one title constant', () => {
  for (const locale of [SITE_LOCALE.en, SITE_LOCALE.pt]) {
    it(`names the person, the page and the role on /cv and /summary (${locale})`, () => {
      expect(readingViews[locale].cv.title).toBe(TITLES[locale].cv);
      expect(readingViews[locale].summary.title).toBe(TITLES[locale].summary);
    });

    it(`keeps both titles within ${MAX_TITLE_LENGTH} characters (${locale})`, () => {
      expect(readingViews[locale].cv.title.length).toBeLessThanOrEqual(MAX_TITLE_LENGTH);
      expect(readingViews[locale].summary.title.length).toBeLessThanOrEqual(MAX_TITLE_LENGTH);
    });
  }
});

describe('ProfilePage JSON-LD on the CV pages', () => {
  const CV_ROUTES = [
    { locale: SITE_LOCALE.en, route: '/cv', page: CvPage },
    { locale: SITE_LOCALE.pt, route: '/pt/cv', page: PtCvPage },
  ];
  for (const { locale, route, page } of CV_ROUTES) {
    it(`dates ${route} from the sitemap lastmod ledger and points at the Person (${locale})`, () => {
      const data = profilePageOf(renderToStaticMarkup(page()));
      expect(ledgerDay(route)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(data.dateModified).toMatch(ISO_DATE_TIME_WITH_ZONE);
      expect(data.dateModified).toBe(`${ledgerDay(route)}T00:00:00Z`);
      expect(data.url).toBe(`${social.site}${route}`);
      expect(data.name).toBe(TITLES[locale].cv);
      expect(data.mainEntity['@id']).toBe(PERSON_ID);
    });
  }
});

describe('ProfilePage JSON-LD on the home pages', () => {
  const HOME_ROUTES = [
    { locale: SITE_LOCALE.en, route: '/', url: social.site },
    { locale: SITE_LOCALE.pt, route: '/pt', url: `${social.site}/pt` },
  ];
  for (const { locale, route, url } of HOME_ROUTES) {
    it(`describes ${route} as a ProfilePage whose main entity is the Person (${locale})`, () => {
      const data = homeProfilePage(locale);
      expect(data['@context']).toBe('https://schema.org');
      expect(data.url).toBe(url);
      expect(data.inLanguage).toBe(SITE_HTML_LANG[locale]);
      expect(data.dateModified).toMatch(ISO_DATE_TIME_WITH_ZONE);
      expect(data.dateModified).toBe(`${ledgerDay(route)}T00:00:00Z`);
      expect(data.mainEntity['@type']).toBe('Person');
      expect(data.mainEntity['@id']).toBe(PERSON_ID);
    });
  }
});
