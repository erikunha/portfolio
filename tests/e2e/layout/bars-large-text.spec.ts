import { settleFrames, VIEWPORTS, WIDTH } from '@/tests/e2e/_helpers/geometry';
import { DOCK_MENU, STATUS_BAR, waitForHydration } from '@/tests/e2e/_helpers/hydration';
import { freezeMotion } from '@/tests/e2e/_helpers/motion';
import { gotoSettled } from '@/tests/e2e/_helpers/streamed';
import { expect, type Page, test } from '@/tests/e2e/_helpers/test';

const PHONES = [
  { width: WIDTH.PHONE_NARROW, height: 568 },
  { width: WIDTH.PHONE_COMPACT, height: 667 },
  { width: WIDTH.PHONE, height: 844 },
] as const;
const HOME_PATHS = ['/', '/pt'] as const;

const TITLE_BAR = '.mobile-title-bar';
const TITLE_MENU = '.mobile-title-bar .menu-trigger';
const DOCK = '.dock';
const DOCK_ENTRIES = '.dock > :is(a, button)';
const TO_TOP = '.to-top-btn';
const PAGE_CONTROLS = 'main :is(a[href], button, input):visible';

const DOUBLE_TEXT = 200;
const SUBPIXEL_PX = 1;
const SCROLLED_PX = 2400;
const CONTROL_SAMPLE_STEP = 4;
const SURVIVING_ENTRIES = 2;
const DOCK_ENTRY_COUNT = 5;

async function setTextSize(page: Page, percent: number): Promise<void> {
  await page.evaluate((size) => {
    document.documentElement.style.fontSize = `${size}%`;
  }, percent);
  await settleFrames(page);
}

async function openAt(
  page: Page,
  viewport: { width: number; height: number },
  path: string,
  percent: number,
): Promise<void> {
  await page.setViewportSize(viewport);
  await freezeMotion(page);
  await gotoSettled(page, path);
  await waitForHydration(page, DOCK_MENU);
  await setTextSize(page, percent);
}

async function scrollTo(page: Page, top: number): Promise<void> {
  await page.evaluate((y) => window.scrollTo({ top: y, behavior: 'instant' }), top);
  await settleFrames(page);
}

async function scrollToEnd(page: Page): Promise<void> {
  await expect
    .poll(async () => {
      await scrollTo(page, Number.MAX_SAFE_INTEGER);
      return page.evaluate(
        () =>
          document.documentElement.scrollHeight - window.innerHeight - Math.round(window.scrollY),
      );
    })
    .toBeLessThanOrEqual(SUBPIXEL_PX);
}

function dockTop(page: Page): Promise<number> {
  return page.locator(DOCK).evaluate((dock) => dock.getBoundingClientRect().top);
}

function roomMissingFor(page: Page): Promise<string[]> {
  return page.locator(DOCK).evaluate((dock) => {
    const height = dock.getBoundingClientRect().height;
    const rooms = {
      pageEnd: getComputedStyle(document.body).paddingBottom,
      scrollPadding: getComputedStyle(document.documentElement).scrollPaddingBottom,
    };
    return Object.entries(rooms)
      .filter(([, room]) => Number.parseFloat(room) < height - 1)
      .map(([name, room]) => `${name} keeps ${room} for a bar ${Math.round(height)}px tall`);
  });
}

for (const viewport of PHONES) {
  for (const path of HOME_PATHS) {
    const where = `${viewport.width}x${viewport.height} on ${path}`;

    test(`at twice the text size nothing ends behind the bottom bar at ${where}`, {
      tag: '@cross-browser',
    }, async ({ page }) => {
      await openAt(page, viewport, path, DOUBLE_TEXT);
      expect(await roomMissingFor(page)).toEqual([]);

      const controls = await page.locator(PAGE_CONTROLS).all();
      expect(controls.length).toBeGreaterThan(CONTROL_SAMPLE_STEP);
      for (const control of controls.filter((_, index) => index % CONTROL_SAMPLE_STEP === 0)) {
        await control.evaluate((element) => {
          element.scrollIntoView({ block: 'end', behavior: 'instant' });
          (element as HTMLElement).focus({ preventScroll: true });
        });
        const bottom = await control.evaluate((element) => element.getBoundingClientRect().bottom);
        expect(bottom).toBeLessThanOrEqual((await dockTop(page)) + SUBPIXEL_PX);
      }

      await scrollToEnd(page);
      const lastLink = page.getByRole('contentinfo').getByRole('link').last();
      await lastLink.focus();
      const linkBottom = await lastLink.evaluate((link) => link.getBoundingClientRect().bottom);
      expect(linkBottom).toBeLessThanOrEqual((await dockTop(page)) + SUBPIXEL_PX);

      const toTop = page.locator(TO_TOP);
      await expect(toTop).toBeInViewport({ ratio: 1 });
      await expect
        .poll(() => toTop.evaluate((button) => button.getBoundingClientRect().bottom))
        .toBeLessThanOrEqual((await dockTop(page)) + SUBPIXEL_PX);
    });

    test(`at twice the text size the title bar menu is on screen for the keyboard at ${where}`, {
      tag: '@cross-browser',
    }, async ({ page }) => {
      await openAt(page, viewport, path, DOUBLE_TEXT);
      await scrollTo(page, SCROLLED_PX);

      await page.locator(TITLE_MENU).focus();

      await expect(page.locator(TITLE_MENU)).toBeInViewport({ ratio: 1 });
    });
  }

  test(`at normal text size the header stays with the reader at ${viewport.width}px`, {
    tag: '@cross-browser',
  }, async ({ page }) => {
    await openAt(page, viewport, HOME_PATHS[0], 100);
    await scrollTo(page, SCROLLED_PX);

    await expect(page.locator(TITLE_BAR)).toBeInViewport({ ratio: 1 });
    await expect(page.locator(STATUS_BAR)).toBeInViewport({ ratio: 1 });
  });
}

for (const viewport of [PHONES[2], VIEWPORTS.DESKTOP]) {
  test(`the room above a jump target doubles with the text at ${viewport.width}px`, {
    tag: '@cross-browser',
  }, async ({ page }) => {
    const room = () =>
      page.evaluate(() =>
        Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop),
      );
    await openAt(page, viewport, HOME_PATHS[0], 100);
    const before = await room();
    expect(before).toBeGreaterThan(0);

    await setTextSize(page, DOUBLE_TEXT);

    expect(Math.abs((await room()) - 2 * before)).toBeLessThanOrEqual(SUBPIXEL_PX);
  });
}

test('a half parsed bottom bar does not stretch the entries it has', {
  tag: '@cross-browser',
}, async ({ page }) => {
  await openAt(page, PHONES[2], HOME_PATHS[0], 100);
  const widths = () =>
    page
      .locator(DOCK_ENTRIES)
      .evaluateAll((entries) => entries.map((entry) => entry.getBoundingClientRect().width));
  const share = (await page.locator(DOCK).evaluate((dock) => dock.clientWidth)) / DOCK_ENTRY_COUNT;
  const widestOfTheWholeBar = Math.max(share, ...(await widths()));

  await page.locator(DOCK).evaluate((dock, keep) => {
    for (const entry of [...dock.children].slice(keep)) entry.remove();
  }, SURVIVING_ENTRIES);

  const left = await widths();
  expect(left).toHaveLength(SURVIVING_ENTRIES);
  expect(Math.max(...left)).toBeLessThanOrEqual(widestOfTheWholeBar + SUBPIXEL_PX);
});
