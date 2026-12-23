import type { ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ usePathname: () => '/' }));

import { SiteShell } from '@/app/_composition/SiteShell';
import { NAVIGATION, siteNavChrome } from '@/content/navigation';
import { SITE_LOCALE, type SiteLocale } from '@/content/site-locale';
import { AppShell } from '@/features/chrome/ui/AppShell';
import { CRTOverlay } from '@/features/motion/ui/CRTOverlay';

const PAGE_TREE_TIMEOUT_MS = 30_000;

const LOCALES: readonly SiteLocale[] = Object.values(SITE_LOCALE);

type ShellProps = { locale: SiteLocale; route?: string };

async function topElement(load: () => Promise<ReactElement>): Promise<ReactElement> {
  return load();
}

function routeModules(): Array<[string, () => Promise<{ default: () => ReactElement }>]> {
  return [
    ['app/(en)/links/en/page', () => import('@/app/(en)/links/en/page')],
    ['app/(pt)/links/page', () => import('@/app/(pt)/links/page')],
    ['app/(en)/cv/page', () => import('@/app/(en)/cv/page')],
    ['app/(en)/summary/page', () => import('@/app/(en)/summary/page')],
    ['app/(pt)/pt/cv/page', () => import('@/app/(pt)/pt/cv/page')],
    ['app/(pt)/pt/summary/page', () => import('@/app/(pt)/pt/summary/page')],
    ['app/(en)/privacy/page', () => import('@/app/(en)/privacy/page')],
    ['app/(pt)/pt/privacy/page', () => import('@/app/(pt)/pt/privacy/page')],
  ];
}

describe('SiteShell', () => {
  for (const locale of LOCALES) {
    it(`builds the ${locale} chrome from the one navigation source`, () => {
      const shell = SiteShell({ locale, children: null });
      expect(shell.type).toBe(AppShell);
      const props = shell.props as React.ComponentProps<typeof AppShell>;

      expect(props.locale).toBe(locale);
      expect(props.chrome).toEqual(siteNavChrome(locale));
      expect(props.skipLabel).toBe(NAVIGATION[locale].copy.skipLabel);
    });

    it(`hands the CRT overlay to the ${locale} frame through the overlay slot`, () => {
      const shell = SiteShell({ locale, children: null });
      const { overlay } = shell.props as React.ComponentProps<typeof AppShell>;
      expect((overlay as ReactElement).type).toBe(CRTOverlay);
    });
  }
});

describe('every page frame is composed in app', { timeout: PAGE_TREE_TIMEOUT_MS }, () => {
  for (const [name, load] of routeModules()) {
    it(`${name} opens with SiteShell`, async () => {
      const { default: Route } = await load();
      const frame = Route();
      expect(frame.type).toBe(SiteShell);
      expect(LOCALES).toContain((frame.props as ShellProps).locale);
    });
  }

  const NOT_FOUND_ROUTES: Array<[SiteLocale, () => Promise<{ default: () => ReactElement }>]> = [
    [SITE_LOCALE.en, () => import('@/app/(en)/[...missing]/not-found')],
    [SITE_LOCALE.pt, () => import('@/app/(pt)/pt/[...missing]/not-found')],
  ];

  for (const [locale, load] of NOT_FOUND_ROUTES) {
    it(`the ${locale} not-found route renders SiteNotFound for its locale`, async () => {
      const { SiteNotFound } = await import('@/app/_composition/SiteNotFound');
      const { default: Route } = await load();
      const frame = Route();
      expect(frame.type).toBe(SiteNotFound);
      expect((frame.props as ShellProps).locale).toBe(locale);
    });
  }

  for (const locale of LOCALES) {
    it(`SiteHome and SiteNotFound open with SiteShell in ${locale}`, async () => {
      const { SiteHome } = await import('@/app/_composition/SiteHome');
      const { SiteNotFound } = await import('@/app/_composition/SiteNotFound');
      const frames = await Promise.all([
        topElement(async () => SiteHome({ locale })),
        topElement(async () => SiteNotFound({ locale })),
      ]);

      for (const frame of frames) {
        expect(frame.type).toBe(SiteShell);
        expect((frame.props as ShellProps).locale).toBe(locale);
      }
    });
  }
});

describe('every static page hands its own route to the shell', {
  timeout: PAGE_TREE_TIMEOUT_MS,
}, () => {
  for (const locale of LOCALES) {
    it(`SiteHome names its route and SiteNotFound names none in ${locale}`, async () => {
      const { SiteHome } = await import('@/app/_composition/SiteHome');
      const { SiteNotFound } = await import('@/app/_composition/SiteNotFound');
      const { localizedPath } = await import('@/content/site-locale');
      const routeOf = (frame: ReactElement) => (frame.props as ShellProps).route;

      expect(routeOf(SiteHome({ locale }))).toBe(localizedPath(locale, '/'));
      expect(routeOf(SiteNotFound({ locale })), 'a 404 has no route of its own').toBeUndefined();
    });
  }

  it('the reading and links routes name their own path', async () => {
    const { readingViews } = await import('@/content/reading-views');
    const { LINKS_PATH } = await import('@/content/links.constants');
    const routeOf = (frame: ReactElement) => (frame.props as ShellProps).route;
    const en = SITE_LOCALE.en;
    const pt = SITE_LOCALE.pt;

    const cases: Array<[string, () => Promise<{ default: () => ReactElement }>, string]> = [
      ['en links', () => import('@/app/(en)/links/en/page'), LINKS_PATH[en]],
      ['pt links', () => import('@/app/(pt)/links/page'), LINKS_PATH[pt]],
      ['en cv', () => import('@/app/(en)/cv/page'), readingViews[en].cv.path],
      ['pt cv', () => import('@/app/(pt)/pt/cv/page'), readingViews[pt].cv.path],
      ['en summary', () => import('@/app/(en)/summary/page'), readingViews[en].summary.path],
      ['pt summary', () => import('@/app/(pt)/pt/summary/page'), readingViews[pt].summary.path],
      ['en privacy', () => import('@/app/(en)/privacy/page'), '/privacy'],
      ['pt privacy', () => import('@/app/(pt)/pt/privacy/page'), '/pt/privacy'],
    ];
    for (const [name, load, route] of cases) {
      const { default: Route } = await load();
      expect(routeOf(Route()), name).toBe(route);
    }
  });
});
