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
const EDGE_TOLERANCE_PX = 2;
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
  { screen: '404', size: BOARD_DESKTOP, under: 40, lines: [2, 2] },
  { screen: '500', size: BOARD_DESKTOP, under: 32, lines: [2, 1] },
  { screen: '404', size: VIEWPORTS.PHONE, under: 44, lines: [2, 2] },
  { screen: '500', size: VIEWPORTS.PHONE, under: 24, lines: [1, 1, 1] },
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

for (const { screen, size, under, lines } of BOARDS) {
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

    test('places the number and breaks the sentence as approved', async ({ page }) => {
      await expect
        .poll(async () => Math.abs((await numberUnderTheHeader(page)) - under))
        .toBeLessThanOrEqual(EDGE_TOLERANCE_PX);
      expect(await waysOutPerLine(page)).toEqual(lines);
    });
  });
}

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

test('the 500 screen offers the id of an error that carries one', {
  tag: '@cross-browser',
}, async ({ page }) => {
  await SCREENS['500'].open(page);

  const { refLabel, copyLabel, metaTitle } = copy.serverError;
  await expect(page).toHaveTitle(metaTitle);
  await expect(page.getByText(refLabel)).toContainText('1a2b...9f0e');
  await expect(page.getByRole('button', { name: copyLabel })).toBeVisible();
});
