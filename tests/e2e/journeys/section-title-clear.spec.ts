import { SECTION_ID, sectionPath } from '@/content/section-registry';
import { localizedPath, SITE_LOCALE, type SiteLocale } from '@/content/site-locale';
import { VIEWPORTS, WIDTH } from '@/tests/e2e/_helpers/geometry';
import { openSectionMenu } from '@/tests/e2e/_helpers/hydration';
import { freezeMotion } from '@/tests/e2e/_helpers/motion';
import { trackPendingRequests } from '@/tests/e2e/_helpers/pending-requests';
import { expect, type Page, test } from '@/tests/e2e/_helpers/test';

const SIZES = [
  VIEWPORTS.PHONE,
  VIEWPORTS.DESKTOP,
  VIEWPORTS.LAPTOP_14_INCH,
  VIEWPORTS.LAPTOP_16_INCH,
] as const;
const BAR_SELECTOR = '.status-bar, .mobile-title-bar, .desktop-topbar';
const STILL_MS = 500;
const READ_EVERY_MS = 50;
const MARK_TOLERANCE_PX = 2;
const MARK_TIMEOUT_MS = 20_000;
const PROJECTS = SECTION_ID.projects;

const MOTION = [
  { name: 'on', prepare: () => Promise.resolve() },
  { name: 'off', prepare: freezeMotion },
] as const;

test.use({ deviceScaleFactor: 1 });

type Route = 'header link' | 'menu link' | 'direct address';
type SectionId = (typeof SECTION_ID)[keyof typeof SECTION_ID];

function distanceFromMark(node: Element): number {
  const padding = Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop);
  const margin = Number.parseFloat(getComputedStyle(node).scrollMarginTop);
  return Math.abs(node.getBoundingClientRect().top - padding - margin);
}

function atRest(page: Page): Promise<void> {
  return page.evaluate(
    ([stillMs, everyMs]) =>
      new Promise<void>((resolve) => {
        let last = window.scrollY;
        let since = performance.now();
        const reading = setInterval(() => {
          if (window.scrollY !== last) {
            last = window.scrollY;
            since = performance.now();
          } else if (performance.now() - since >= stillMs) {
            clearInterval(reading);
            resolve();
          }
        }, everyMs);
      }),
    [STILL_MS, READ_EVERY_MS] as const,
  );
}

function titleBelowBars(page: Page, id: string = PROJECTS): Promise<number> {
  return page.locator(`#${id}`).evaluate((section, bars) => {
    const bottom = Math.max(
      ...Array.from(document.querySelectorAll(bars), (bar) => bar.getBoundingClientRect().bottom),
    );
    const title = section.querySelector('h2')?.getBoundingClientRect().top ?? Number.NaN;
    return title - bottom;
  }, BAR_SELECTOR);
}

async function follow(
  page: Page,
  locale: SiteLocale,
  route: Route,
  id: SectionId = PROJECTS,
): Promise<void> {
  const href = sectionPath(locale, id);
  if (route === 'direct address') {
    await page.goto(href);
    return;
  }
  const requests = trackPendingRequests(page);
  await page.goto(localizedPath(locale, '/'));
  await requests.answered();
  if (route === 'menu link') {
    await openSectionMenu(page);
    await page.locator(`#section-nav a[href="${href}"]`).click();
    return;
  }
  await page.locator(`.desktop-topbar a[href="${href}"]`).click();
}

for (const locale of Object.values(SITE_LOCALE)) {
  for (const size of SIZES) {
    const routes: readonly Route[] =
      size.width < WIDTH.TABLET
        ? ['menu link', 'direct address']
        : ['header link', 'menu link', 'direct address'];
    for (const motion of MOTION) {
      for (const route of routes) {
        test(`the section title clears the header: ${route}, motion ${motion.name}, ${locale} at ${size.width}px`, {
          tag: '@cross-browser',
        }, async ({ page }) => {
          await motion.prepare(page);
          await page.setViewportSize(size);

          await follow(page, locale, route);

          await expect.poll(() => new URL(page.url()).hash).toBe(`#${PROJECTS}`);
          await page.waitForLoadState('load');
          await expect(page.locator(`#${PROJECTS}`)).toBeInViewport();
          await atRest(page);
          await expect
            .poll(() => titleBelowBars(page), { message: 'the title is fully below the bars' })
            .toBeGreaterThanOrEqual(0);
        });
      }
    }
  }
}

for (const size of SIZES) {
  for (const motion of MOTION) {
    test(`the title of a far section clears the header: menu link, motion ${motion.name}, at ${size.width}px`, {
      tag: '@cross-browser',
    }, async ({ page }) => {
      await motion.prepare(page);
      await page.setViewportSize(size);

      await follow(page, SITE_LOCALE.pt, 'menu link', SECTION_ID.career);

      await atRest(page);
      await expect(page.locator(`#${SECTION_ID.career} h2`)).toBeInViewport();
      await expect.poll(() => titleBelowBars(page, SECTION_ID.career)).toBeGreaterThanOrEqual(0);
    });
  }
}

const READER_SCROLL_Y = 300;
const PAGE_TOP = 0;
const SMOOTH_FRAME_LEAP_PX = 2000;
const UNDER_WAY_PX = 200;
const MOMENTS = ['while the page scrolls', 'once it rests'] as const;
const CONTACT = SECTION_ID.contact;

function scrollBarTo(page: Page, announcedBy: string | null): Promise<void> {
  return page.evaluate(
    ([type, top]) => {
      if (type) window.dispatchEvent(new Event(type));
      window.scrollTo({ top, behavior: 'instant' });
    },
    [announcedBy, READER_SCROLL_Y] as const,
  );
}

const TAKEOVERS = {
  'the wheel': { take: (page: Page) => scrollBarTo(page, 'wheel'), endsAt: READER_SCROLL_Y },
  'a touch': { take: (page: Page) => scrollBarTo(page, 'touchstart'), endsAt: READER_SCROLL_Y },
  'a key': { take: (page: Page) => page.keyboard.press('Home'), endsAt: PAGE_TOP },
  'the scroll bar, which sends no event,': {
    take: (page: Page) => scrollBarTo(page, null),
    endsAt: READER_SCROLL_Y,
  },
} as const;

const scrollPosition = (page: Page) => page.evaluate(() => Math.round(window.scrollY));

async function startHeaderJump(page: Page, id: SectionId = PROJECTS): Promise<void> {
  await page.setViewportSize(VIEWPORTS.LAPTOP_16_INCH);
  await follow(page, SITE_LOCALE.pt, 'header link', id);
  await page.waitForFunction((past) => window.scrollY > past, UNDER_WAY_PX);
}

async function expectTheReaderKeepsThePage(
  page: Page,
  endsAt: number,
  leap: number = 0,
): Promise<void> {
  await expect
    .poll(() => scrollPosition(page), { message: 'the page goes where the reader took it' })
    .toBeLessThanOrEqual(endsAt + leap);
  await atRest(page);
  const rest = await scrollPosition(page);
  expect(rest, 'the page stays put').toBeGreaterThanOrEqual(endsAt);
  expect(rest, 'the page stays put').toBeLessThanOrEqual(endsAt + leap);
  await expect(page.locator(`#${PROJECTS}`)).not.toBeInViewport();
}

test.describe('a section link never takes the scroll from the reader', {
  tag: '@cross-browser',
}, () => {
  for (const [means, { take, endsAt }] of Object.entries(TAKEOVERS)) {
    for (const moment of MOMENTS) {
      test(`${means} ${moment}`, async ({ page }) => {
        await startHeaderJump(page);
        if (moment === 'once it rests') await atRest(page);

        await take(page);

        const underWay = moment === 'while the page scrolls' && endsAt !== PAGE_TOP;
        await expectTheReaderKeepsThePage(page, endsAt, underWay ? SMOOTH_FRAME_LEAP_PX : 0);
      });
    }
  }

  test('a second link wins over the first, and still comes to rest on its mark', async ({
    page,
  }) => {
    await startHeaderJump(page, CONTACT);

    await page
      .locator(`.desktop-topbar a[href="${sectionPath(SITE_LOCALE.pt, PROJECTS)}"]`)
      .click();

    await atRest(page);
    await expect.poll(() => titleBelowBars(page)).toBeGreaterThanOrEqual(0);
    await expect(page.locator(`#${PROJECTS} h2`)).toBeInViewport();
  });

  test('a browser without scrollend still arrives and keeps the reader in charge', async ({
    page,
  }) => {
    const failures: Error[] = [];
    page.on('pageerror', (failure) => failures.push(failure));
    await page.addInitScript(() => {
      const listen = window.addEventListener.bind(window);
      window.addEventListener = ((type: string, ...rest: [EventListener]) => {
        if (type !== 'scrollend') listen(type, ...rest);
      }) as typeof window.addEventListener;
    });
    await startHeaderJump(page);
    await atRest(page);
    await expect(page.locator(`#${PROJECTS}`)).toBeInViewport();

    await scrollBarTo(page, null);

    await expectTheReaderKeepsThePage(page, READER_SCROLL_Y);
    expect(failures).toEqual([]);
  });

  test('a browser without scrollend rests the title below the bars', async ({ page }) => {
    await page.addInitScript(() => {
      let owner: object | null = window;
      while (owner) {
        Reflect.deleteProperty(owner, 'onscrollend');
        owner = Object.getPrototypeOf(owner);
      }
      const listen = window.addEventListener.bind(window);
      window.addEventListener = ((type: string, ...rest: [EventListener]) => {
        if (type !== 'scrollend') listen(type, ...rest);
      }) as typeof window.addEventListener;
    });

    await startHeaderJump(page);

    await expect
      .poll(() => page.locator(`#${PROJECTS}`).evaluate(distanceFromMark), {
        message: 'the section rests on its mark',
        timeout: MARK_TIMEOUT_MS,
      })
      .toBeLessThanOrEqual(MARK_TOLERANCE_PX);
    expect(await titleBelowBars(page)).toBeGreaterThanOrEqual(0);
  });
});
