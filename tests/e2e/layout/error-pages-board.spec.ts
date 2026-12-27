import { errorsContent } from '@/content/errors';
import { SITE_LOCALE } from '@/content/site-locale';
import { VIEWPORTS, WIDTH } from '@/tests/e2e/_helpers/geometry';
import { CRASH_SURFACE, crashOnce } from '@/tests/e2e/_helpers/injected-crash';
import { installMockBackend } from '@/tests/e2e/_helpers/mock-backend';
import { gotoSettled } from '@/tests/e2e/_helpers/streamed';
import { expect, type Page, test } from '@/tests/e2e/_helpers/test';

const BOARD_DESKTOP = { width: WIDTH.DESKTOP, height: 800 } as const;
const MISSING_PAGE = '/old-case-study';
const DIGEST = '1a2b3c4d5e6f9f0e';
const copy = errorsContent[SITE_LOCALE.en];

const SCREENS = {
  '404': {
    title: copy.notFound.title,
    open: (page: Page) => gotoSettled(page, MISSING_PAGE),
  },
  '500': {
    title: copy.serverError.title,
    open: async (page: Page) => {
      await crashOnce(page, CRASH_SURFACE.route, DIGEST);
      await page.goto('/');
    },
  },
};

const BOARDS = [
  { screen: '404', size: BOARD_DESKTOP, lines: [2, 2] },
  { screen: '500', size: BOARD_DESKTOP, lines: [2, 1] },
  { screen: '404', size: VIEWPORTS.PHONE, lines: [2, 2] },
  { screen: '500', size: VIEWPORTS.PHONE, lines: [1, 1, 1] },
] as const;

function numberUnderTheHeader(page: Page): Promise<number> {
  return page.evaluate(() => {
    const bars = [...document.querySelectorAll('header.desktop-topbar, header.mobile-title-bar')]
      .map((bar) => bar.getBoundingClientRect())
      .filter((box) => box.height > 0);
    const number = document.querySelector('.water-number') as HTMLElement;
    return number.getBoundingClientRect().top - Math.max(...bars.map((box) => box.bottom));
  });
}

function spaceAroundTheContent(page: Page): Promise<{ above: number; below: number }> {
  return page.evaluate(() => {
    const boxes = (selector: string) =>
      [...document.querySelectorAll(selector)]
        .map((element) => element.getBoundingClientRect())
        .filter((box) => box.height > 0);
    const headerBottom = Math.max(
      ...boxes('header.desktop-topbar, header.mobile-title-bar').map((box) => box.bottom),
    );
    const dockTop = Math.min(
      innerHeight,
      ...boxes('nav')
        .filter((box) => box.top > innerHeight / 2 && box.bottom >= innerHeight - 1)
        .map((box) => box.top),
    );
    const number = boxes('main .water-number')[0] as DOMRect;
    const lastLine = Math.max(...boxes('main p, main a, main button').map((box) => box.bottom));
    return { above: number.top - headerBottom, below: dockTop - lastLine };
  });
}

function waysOutPerLine(page: Page): Promise<number[]> {
  return page.evaluate(() => {
    const perLine = new Map<number, number>();
    for (const control of document.querySelectorAll('main .err-say')) {
      const top = Math.round(control.getBoundingClientRect().top);
      perLine.set(top, (perLine.get(top) ?? 0) + 1);
    }
    return [...perLine.values()];
  });
}

test.beforeEach(async ({ page }) => {
  await installMockBackend(page, { log: 'accept' });
});

for (const { screen, size, lines } of BOARDS) {
  test.describe(`the ${screen} screen at ${size.width}x${size.height}`, {
    tag: '@cross-browser',
  }, () => {
    const phone = size.width === VIEWPORTS.PHONE.width;
    test.use({ viewport: size, isMobile: phone, hasTouch: phone });

    test.beforeEach(async ({ page }) => {
      const { open, title } = SCREENS[screen];
      await open(page);
      await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
    });

    test('breaks the sentence as approved', async ({ page }) => {
      expect(await waysOutPerLine(page)).toEqual(lines);
    });
  });
}

const CENTER_TOLERANCE_PX = 12;
const CENTERED_SIZES = [
  { width: WIDTH.DESKTOP_FULL_HD, height: 1080 },
  { width: WIDTH.DESKTOP_LARGE, height: 799 },
  BOARD_DESKTOP,
  VIEWPORTS.DESKTOP,
  VIEWPORTS.TABLET,
  VIEWPORTS.PHONE,
] as const;

const CLEARANCE_SIZES = [
  BOARD_DESKTOP,
  VIEWPORTS.DESKTOP,
  VIEWPORTS.TABLET,
  VIEWPORTS.PHONE,
  { width: WIDTH.PHONE_COMPACT, height: 667 },
  VIEWPORTS.PHONE_NARROW,
] as const;

for (const screen of ['404', '500'] as const) {
  test.describe(`the ${screen} number and the header`, { tag: '@cross-browser' }, () => {
    for (const size of CLEARANCE_SIZES) {
      test(`the header leaves the number whole at ${size.width}x${size.height}`, async ({
        page,
      }) => {
        await page.setViewportSize(size);
        const { open, title } = SCREENS[screen];
        await open(page);
        await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();

        await expect.poll(() => numberUnderTheHeader(page)).toBeGreaterThanOrEqual(0);
      });
    }
  });
}

for (const screen of ['404', '500'] as const) {
  test.describe(`the ${screen} content on the free screen`, { tag: '@cross-browser' }, () => {
    for (const size of CENTERED_SIZES) {
      test(`leaves the same space above and below at ${size.width}x${size.height}`, async ({
        page,
      }) => {
        await page.setViewportSize(size);
        const { open, title } = SCREENS[screen];
        await open(page);
        await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();

        await expect
          .poll(async () => {
            const { above, below } = await spaceAroundTheContent(page);
            return Math.abs(above - below);
          })
          .toBeLessThanOrEqual(CENTER_TOLERANCE_PX);
      });
    }
  });
}

test('the 500 screen offers the id of an error that carries one', {
  tag: '@cross-browser',
}, async ({ page }) => {
  await SCREENS['500'].open(page);

  const { refLabel, copyLabel, metaTitle } = copy.serverError;
  await expect(page).toHaveTitle(metaTitle);
  await expect(page.getByText(refLabel)).toContainText('1a2b...9f0e');
  await expect(page.getByRole('button', { name: copyLabel })).toBeVisible();
});
