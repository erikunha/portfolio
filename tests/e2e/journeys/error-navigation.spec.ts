import { brandByLocale } from '@/content/brand';
import { LINKS_PATH } from '@/content/links.constants';
import { NAVIGATION } from '@/content/navigation';
import { READING_PATHS } from '@/content/reading-paths';
import { SECTION_ID, sectionPath } from '@/content/section-registry';
import { serverErrorPage } from '@/content/server-error-page';
import { localizedPath, SITE_LOCALE, type SiteLocale } from '@/content/site-locale';
import { MOBILE_HERO_SELECTOR } from '@/lib/dom/section-spy';
import { VIEWPORTS } from '@/tests/e2e/_helpers/geometry';
import { CRASH_SURFACE, crashOnce } from '@/tests/e2e/_helpers/injected-crash';
import { installMockBackend } from '@/tests/e2e/_helpers/mock-backend';
import { freezeMotion } from '@/tests/e2e/_helpers/motion';
import { expect, type Page, test } from '@/tests/e2e/_helpers/test';

const DESKTOP = VIEWPORTS.DESKTOP;
const PHONE = VIEWPORTS.PHONE;
const BLANK = 'about:blank';

type SectionKey = 'home' | 'projects' | 'shell' | 'contact';
type Route = { surface: 'header' | 'drawer' | 'dock'; key: SectionKey; width: number };

const DRAWER_KEYS: readonly SectionKey[] = ['home', 'projects', 'shell', 'contact'];
const DOCK_KEYS: readonly SectionKey[] = ['home', 'projects', 'shell'];
const HEADER_KEYS: readonly SectionKey[] = ['home', 'projects', 'contact'];

const ROUTES: readonly Route[] = [
  ...HEADER_KEYS.map((key) => ({ surface: 'header' as const, key, width: DESKTOP.width })),
  ...[DESKTOP.width, PHONE.width].flatMap((width) =>
    DRAWER_KEYS.map((key) => ({ surface: 'drawer' as const, key, width })),
  ),
  ...DOCK_KEYS.map((key) => ({ surface: 'dock' as const, key, width: PHONE.width })),
];

const viewportFor = (width: number) => (width === DESKTOP.width ? DESKTOP : PHONE);
const homePath = (locale: SiteLocale) => localizedPath(locale, '/');

async function openDrawer(page: Page, locale: SiteLocale, width: number): Promise<void> {
  const { copy } = NAVIGATION[locale];
  const trigger =
    width === PHONE.width
      ? page.locator('.dock button')
      : page.getByRole('button', { name: copy.openMenu });
  await trigger.click();
  await expect(page.locator('#section-nav')).toBeVisible();
}

async function follow(page: Page, locale: SiteLocale, route: Route): Promise<void> {
  const href = sectionPath(locale, SECTION_ID[route.key]);
  if (route.surface === 'drawer') {
    await openDrawer(page, locale, route.width);
    await page.locator(`#section-nav a[href="${href}"]`).click();
  } else if (route.surface === 'dock') {
    await page.locator(`.dock a[href="${href}"]`).click();
  } else if (route.key === 'home') {
    await page.getByRole('link', { name: brandByLocale[locale].accessibleName }).first().click();
  } else {
    await page.locator(`.desktop-topbar a[href="${href}"]`).click();
  }
}

async function expectArrival(page: Page, locale: SiteLocale, key: SectionKey): Promise<void> {
  await expect.poll(() => new URL(page.url()).pathname).toBe(homePath(locale));
  if (key === 'home') {
    const hero = page.locator(`#${SECTION_ID.home}, ${MOBILE_HERO_SELECTOR}`);
    await expect(hero.filter({ visible: true }).first()).toBeInViewport();
  } else {
    await expect(page.locator(`#${SECTION_ID[key]}`)).toBeInViewport();
  }
}

async function crashFirstLoadOnly(page: Page): Promise<void> {
  await page.addInitScript(() => {
    Object.assign(window, { nativeObserve: ResizeObserver.prototype.observe });
  });
  await crashOnce(page, CRASH_SURFACE.route);
  await page.addInitScript(() => {
    if (sessionStorage.getItem('crashed')) {
      const saved = window as unknown as { nativeObserve: ResizeObserver['observe'] };
      ResizeObserver.prototype.observe = saved.nativeObserve;
    }
    sessionStorage.setItem('crashed', '1');
  });
}

async function goBackToTheStart(page: Page, start: string): Promise<void> {
  if (page.url() === start) {
    await page.goBack();
    if (page.url() !== BLANK) {
      await page.waitForLoadState('networkidle');
      await page.goBack();
    }
    await expect(page).toHaveURL(BLANK);
    return;
  }
  await page.goBack();
  await expect(page).toHaveURL(start);
  await page.waitForLoadState('networkidle');
  await page.goBack();
  await expect(page).toHaveURL(BLANK);
}

const ERROR_SCREENS = {
  '404': async (page: Page, locale: SiteLocale) => {
    await page.goto(localizedPath(locale, '/no-such-page'));
    await page.waitForLoadState('networkidle');
  },
  '500': async (page: Page, locale: SiteLocale) => {
    await crashFirstLoadOnly(page);
    await page.goto(homePath(locale));
    await expect(
      page.getByRole('heading', { level: 1, name: serverErrorPage[locale].title }),
    ).toBeVisible();
    await page.waitForLoadState('networkidle');
  },
};

test.beforeEach(async ({ page }) => {
  await installMockBackend(page, { log: 'accept' });
});

for (const locale of Object.values(SITE_LOCALE)) {
  for (const [screen, open] of Object.entries(ERROR_SCREENS)) {
    test.describe(`leaving the ${screen} screen, ${locale}`, { tag: '@cross-browser' }, () => {
      for (const route of ROUTES) {
        test(`${route.surface} ${route.key} at ${route.width}px, then back`, async ({ page }) => {
          await freezeMotion(page);
          await page.setViewportSize(viewportFor(route.width));
          await open(page, locale);
          const start = page.url();

          await follow(page, locale, route);
          await expectArrival(page, locale, route.key);

          await page.waitForLoadState('networkidle');
          await goBackToTheStart(page, start);
        });
      }
    });
  }

  const readingPages = [
    localizedPath(locale, READING_PATHS.cv),
    localizedPath(locale, READING_PATHS.summary),
    localizedPath(locale, '/privacy'),
    LINKS_PATH[locale],
  ];

  test.describe(`Home from a reading page, ${locale}`, { tag: '@cross-browser' }, () => {
    for (const path of readingPages) {
      for (const route of ROUTES.filter(
        ({ surface, key }) => key === 'home' && surface !== 'header',
      )) {
        test(`${path}: ${route.surface} at ${route.width}px`, async ({ page }) => {
          await freezeMotion(page);
          await page.setViewportSize(viewportFor(route.width));
          await page.goto(path);
          await page.waitForLoadState('networkidle');

          await follow(page, locale, route);
          await expectArrival(page, locale, 'home');
        });
      }
    }
  });

  test.describe(`Home on the home page, ${locale}`, { tag: '@cross-browser' }, () => {
    for (const route of ROUTES.filter(
      ({ surface, key }) => key === 'home' && surface !== 'header',
    )) {
      test(`${route.surface} at ${route.width}px scrolls up smoothly in place`, async ({
        page,
      }) => {
        await page.setViewportSize(viewportFor(route.width));
        await page.goto(homePath(locale));
        await page.waitForLoadState('networkidle');
        await page.evaluate((id) => {
          document.getElementById(id)?.scrollIntoView({ behavior: 'instant' });
          const scrollTo = window.scrollTo.bind(window);
          window.scrollTo = ((options: ScrollToOptions) => {
            document.documentElement.dataset.scrollBehavior = options.behavior;
            scrollTo(options);
          }) as typeof window.scrollTo;
        }, SECTION_ID.projects);
        await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);

        await follow(page, locale, route);

        await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
        await expect(page.locator('html')).toHaveAttribute('data-scroll-behavior', 'smooth');
        expect(new URL(page.url()).hash).toBe('');
      });
    }
  });
}
