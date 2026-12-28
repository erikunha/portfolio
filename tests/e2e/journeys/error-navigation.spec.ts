import { brandByLocale } from '@/content/brand';
import { LINKS_PATH } from '@/content/links.constants';
import { NAVIGATION } from '@/content/navigation';
import { READING_PATHS } from '@/content/reading-paths';
import { SECTION_ID, sectionPath } from '@/content/section-registry';
import { serverErrorPage } from '@/content/server-error-page';
import { localizedPath, SITE_LOCALE, type SiteLocale } from '@/content/site-locale';
import { MOBILE_HERO_SELECTOR } from '@/lib/dom/section-spy';
import { FAILED_ADDRESS_MARK } from '@/lib/errors/failed-address';
import { VIEWPORTS } from '@/tests/e2e/_helpers/geometry';
import {
  COMMIT_POLL_MS,
  COMMITTED_CONSTANTS,
  isCommittedToReact,
} from '@/tests/e2e/_helpers/hydration';
import { CRASH_SURFACE, crashOnce } from '@/tests/e2e/_helpers/injected-crash';
import { installMockBackend } from '@/tests/e2e/_helpers/mock-backend';
import { freezeMotion } from '@/tests/e2e/_helpers/motion';
import { expect, type Page, test } from '@/tests/e2e/_helpers/test';

const DESKTOP = VIEWPORTS.DESKTOP;
const PHONE = VIEWPORTS.PHONE;
const BLANK = 'about:blank';
const TRAVERSALS_KEY = 'traversals';
const DOCUMENTS_KEY = 'documents-seen';
const TOLERANCE_PX = 2;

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

const COMMIT_TIMEOUT_MS = 15_000;

async function settled(page: Page): Promise<void> {
  await page.waitForLoadState('load');
  try {
    await page.waitForFunction(
      isCommittedToReact as (args: unknown) => boolean,
      ['main', ...COMMITTED_CONSTANTS],
      { timeout: COMMIT_TIMEOUT_MS, polling: COMMIT_POLL_MS },
    );
  } catch (cause) {
    throw new Error(`\`main\` did not commit to React within ${COMMIT_TIMEOUT_MS} ms`, { cause });
  }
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
  await page.waitForLoadState('load');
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
    const saved = window as unknown as { nativeObserve: ResizeObserver['observe'] };
    if (sessionStorage.getItem('crashed')) {
      ResizeObserver.prototype.observe = saved.nativeObserve;
      return;
    }
    const armed = ResizeObserver.prototype.observe;
    ResizeObserver.prototype.observe = function observe(target, options) {
      try {
        armed.call(this, target, options);
      } catch (failure) {
        sessionStorage.setItem('crashed', '1');
        throw failure;
      }
    };
  });
}

function onceHealed(failedAddress: string): string {
  const url = new URL(failedAddress);
  if (url.search === FAILED_ADDRESS_MARK) url.search = '';
  return url.href;
}

async function goBackToTheStart(page: Page, start: string): Promise<void> {
  if (page.url() === start) {
    await page.goBack();
    if (page.url() !== BLANK) {
      await settled(page);
      await page.goBack();
    }
    await expect(page).toHaveURL(BLANK);
    return;
  }
  await page.goBack();
  await expect(page).toHaveURL(onceHealed(start));
  await settled(page);
  await page.goBack();
  await expect(page).toHaveURL(BLANK);
}

const ERROR_SCREENS = {
  '404': async (page: Page, locale: SiteLocale) => {
    await page.goto(localizedPath(locale, '/no-such-page'));
    await settled(page);
  },
  '500': async (page: Page, locale: SiteLocale) => {
    await crashFirstLoadOnly(page);
    await page.goto(homePath(locale));
    await expect(
      page.getByRole('heading', { level: 1, name: serverErrorPage[locale].title }),
    ).toBeVisible();
    await settled(page);
  },
};

test.beforeEach(async ({ page }) => {
  await installMockBackend(page, { log: 'accept' });
});

test.describe('section links on the 500 screen', { tag: '@cross-browser' }, () => {
  const projects: Route = { surface: 'drawer', key: 'projects', width: DESKTOP.width };
  const contact: Route = { surface: 'drawer', key: 'contact', width: DESKTOP.width };
  const home = homePath(SITE_LOCALE.en);

  const heading = (page: Page) =>
    page.getByRole('heading', { level: 1, name: serverErrorPage[SITE_LOCALE.en].title });

  async function countDocumentsSeen(page: Page): Promise<() => Promise<number>> {
    await page.addInitScript((key) => {
      const count = () =>
        sessionStorage.setItem(key, String(Number(sessionStorage.getItem(key)) + 1));
      if (window !== window.top) return;
      if ((document as Document & { prerendering?: boolean }).prerendering) {
        document.addEventListener('prerenderingchange', count, { once: true });
      } else count();
    }, DOCUMENTS_KEY);
    return () => page.evaluate((key) => Number(sessionStorage.getItem(key)), DOCUMENTS_KEY);
  }

  async function openFailedAt(page: Page, path: string): Promise<void> {
    await crashFirstLoadOnly(page);
    await page.goto(path);
    await expect(heading(page)).toBeVisible();
    await settled(page);
  }

  test.beforeEach(async ({ page }) => {
    await freezeMotion(page);
    await page.setViewportSize(DESKTOP);
  });

  test('load one new document in one history step', async ({ page }) => {
    await page.addInitScript((key) => {
      window.addEventListener('popstate', () => {
        sessionStorage.setItem(key, String(Number(sessionStorage.getItem(key)) + 1));
      });
    }, TRAVERSALS_KEY);
    const documentsSeen = await countDocumentsSeen(page);
    await openFailedAt(page, home);
    const entries = await page.evaluate(() => history.length);
    const documents = await documentsSeen();

    await follow(page, SITE_LOCALE.en, projects);
    await expectArrival(page, SITE_LOCALE.en, 'projects');
    await settled(page);

    expect(await documentsSeen(), 'one new document').toBe(documents + 1);
    expect(await page.evaluate(() => history.length), 'one new history entry').toBe(entries + 1);
    const traversals = await page.evaluate(
      (key) => Number(sessionStorage.getItem(key)),
      TRAVERSALS_KEY,
    );
    expect(traversals, 'history steps the page saw').toBe(0);
  });

  test('load the section the page failed at', async ({ page }) => {
    await openFailedAt(page, sectionPath(SITE_LOCALE.en, SECTION_ID.projects));
    expect(new URL(page.url()).hash, 'the address keeps the section').toBe(
      `#${SECTION_ID.projects}`,
    );

    await follow(page, SITE_LOCALE.en, projects);
    await expectArrival(page, SITE_LOCALE.en, 'projects');
  });

  test('still work after Back from the section', async ({ page }) => {
    await openFailedAt(page, home);
    await follow(page, SITE_LOCALE.en, { ...projects, surface: 'header' });
    await expectArrival(page, SITE_LOCALE.en, 'projects');

    await page.goBack();
    await settled(page);
    await expect.poll(() => new URL(page.url()).search, 'a page that works').toBe('');
    await follow(page, SITE_LOCALE.en, { ...contact, surface: 'header' });
    await expectArrival(page, SITE_LOCALE.en, 'contact');
  });

  test('leave a clean address on a page that works', async ({ page, baseURL }) => {
    await page.goto(`${home}${FAILED_ADDRESS_MARK}`);

    await expect(page).toHaveURL(new URL(home, baseURL).href);
  });

  test('leave a clean address once a retry works', async ({ page, baseURL }) => {
    await openFailedAt(page, home);

    await page.locator('.err-sentence button').first().click();
    await expect(heading(page)).toHaveCount(0);

    await expect(page).toHaveURL(new URL(home, baseURL).href);
  });

  test('load a new document each time when every document fails', async ({ page }) => {
    const documentsSeen = await countDocumentsSeen(page);
    await crashOnce(page, CRASH_SURFACE.route);
    await page.goto(home);
    await expect(heading(page)).toBeVisible();
    await settled(page);
    const documents = await documentsSeen();

    await follow(page, SITE_LOCALE.en, projects);
    await expect.poll(documentsSeen).toBe(documents + 1);
    await expect(heading(page)).toBeVisible();
    await settled(page);

    await follow(page, SITE_LOCALE.en, contact);
    await expect.poll(documentsSeen).toBe(documents + 2);
    await expect(heading(page)).toBeVisible();
  });
});

function distanceFromMark(node: Element): number {
  const padding = Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop);
  const margin = Number.parseFloat(getComputedStyle(node).scrollMarginTop);
  return Math.abs(node.getBoundingClientRect().top - padding - margin);
}

for (const locale of Object.values(SITE_LOCALE)) {
  for (const surface of Object.values(CRASH_SURFACE)) {
    for (const viewport of [PHONE, DESKTOP]) {
      for (const id of [SECTION_ID.projects, SECTION_ID.guitar]) {
        test(`try again lands on ${id} from the address, ${surface} crash, ${locale} at ${viewport.width}px`, {
          tag: '@cross-browser',
        }, async ({ page }) => {
          await freezeMotion(page);
          await page.setViewportSize(viewport);
          await crashOnce(page, surface);
          await page.goto(sectionPath(locale, id));

          await page.locator('.err-sentence button').click();

          const section = page.locator(`#${id}`);
          await expect(section).toBeFocused();
          await expect
            .poll(() => section.evaluate(distanceFromMark), {
              message: 'the section is on its mark',
            })
            .toBeLessThanOrEqual(TOLERANCE_PX);
          await expect(section).toBeInViewport();
        });
      }
    }
  }
}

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

          await settled(page);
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
          await settled(page);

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
        await settled(page);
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
