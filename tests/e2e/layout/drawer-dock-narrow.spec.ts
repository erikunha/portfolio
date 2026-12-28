import { NAVIGATION } from '@/content/navigation';
import { SITE_LOCALE, type SiteLocale } from '@/content/site-locale';
import { boxOf, horizontalOverflow, WIDTH } from '@/tests/e2e/_helpers/geometry';
import { DOCK_MENU, waitForHydration } from '@/tests/e2e/_helpers/hydration';
import { freezeMotion } from '@/tests/e2e/_helpers/motion';
import { scrollOffsetsInWindow, waitForSameReading } from '@/tests/e2e/_helpers/observe-window';
import { gotoSettled } from '@/tests/e2e/_helpers/streamed';
import { tabKey } from '@/tests/e2e/_helpers/tab-key';
import { expect, type Page, test } from '@/tests/e2e/_helpers/test';

const SMALL_PHONE = { width: WIDTH.PHONE_NARROW, height: 568 } as const;
const HOME_PATHS: Record<SiteLocale, string> = { en: '/', pt: '/pt' };
const DRAWER = '#section-drawer';
const DOCK_CONTROLS = '.dock > a, .dock > button';
const DRAWER_ROWS = `${DRAWER} a[href], ${DRAWER} button`;
const SCROLL_LOCK = 'html[data-scroll-locked]';
const SUBPIXEL_PX = 1;
const SCROLLED_PX = 400;
const WHEEL_PX = 600;
const SCROLL_STILL_GAP_MS = 150;
const SCROLL_OBSERVATION_WINDOW_MS = 150;
const WEBKIT = 'webkit';
const SCROLL_KEY = 'PageDown';

async function openAt320(page: Page, locale: SiteLocale): Promise<void> {
  await page.setViewportSize(SMALL_PHONE);
  await freezeMotion(page);
  await gotoSettled(page, HOME_PATHS[locale]);
  await waitForHydration(page, DOCK_MENU);
}

async function openDrawerOnScrolledPage(page: Page, locale: SiteLocale): Promise<number> {
  await openAt320(page, locale);
  await page.evaluate((top) => window.scrollTo(0, top), SCROLLED_PX);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  await waitForSameReading(() => page.evaluate(() => window.scrollY), SCROLL_STILL_GAP_MS);
  const before = await page.evaluate(() => window.scrollY);
  expect(before, 'the page was scrolled before the drawer opened').toBeGreaterThan(0);
  await page.locator(DOCK_MENU).click();
  await expect(page.locator(DRAWER)).toHaveClass(/is-open/);
  return before;
}

for (const locale of Object.values(SITE_LOCALE)) {
  test.describe(`dock and drawer at ${SMALL_PHONE.width}x${SMALL_PHONE.height}, ${locale}`, {
    tag: '@cross-browser',
  }, () => {
    test('every dock control sits inside the viewport with its label whole', async ({ page }) => {
      await openAt320(page, locale);

      const boxes = await page.locator(DOCK_CONTROLS).evaluateAll((nodes) =>
        nodes.map((node) => {
          const box = node.getBoundingClientRect();
          return {
            label: node.textContent?.trim() ?? '',
            left: box.left,
            right: box.right,
            top: box.top,
            bottom: box.bottom,
            clipped: node.scrollWidth > node.clientWidth,
          };
        }),
      );

      expect(boxes.map((box) => box.label)).toEqual(
        NAVIGATION[locale].dock.map((control) => control.label),
      );
      for (const box of boxes) {
        expect(box.left, `${box.label} starts left of the viewport`).toBeGreaterThanOrEqual(0);
        expect(box.right, `${box.label} ends right of the viewport`).toBeLessThanOrEqual(
          SMALL_PHONE.width + SUBPIXEL_PX,
        );
        expect(box.top, `${box.label} starts above the viewport`).toBeGreaterThanOrEqual(0);
        expect(box.bottom, `${box.label} ends below the viewport`).toBeLessThanOrEqual(
          SMALL_PHONE.height + SUBPIXEL_PX,
        );
        expect(box.clipped, `${box.label} is wider than its control`).toBe(false);
      }
      expect(await horizontalOverflow(page)).toEqual([]);
    });

    test('every drawer row fits the width and the page does not scroll sideways', async ({
      page,
    }) => {
      await openAt320(page, locale);
      await page.locator(DOCK_MENU).click();
      await expect(page.locator(DRAWER)).toHaveClass(/is-open/);

      const rows = await page.locator(DRAWER_ROWS).evaluateAll((nodes) =>
        nodes.map((node) => {
          const box = node.getBoundingClientRect();
          return {
            label: (node.textContent ?? '').trim().replace(/\s+/g, ' '),
            left: box.left,
            right: box.right,
            clipped: node.scrollWidth > node.clientWidth,
          };
        }),
      );

      expect(rows.length).toBeGreaterThan(0);
      for (const row of rows) {
        expect(row.left, `${row.label} starts left of the viewport`).toBeGreaterThanOrEqual(0);
        expect(row.right, `${row.label} ends right of the viewport`).toBeLessThanOrEqual(
          SMALL_PHONE.width + SUBPIXEL_PX,
        );
        expect(row.clipped, `${row.label} is wider than its row`).toBe(false);
      }
      expect(await horizontalOverflow(page)).toEqual([]);
    });

    test('the open drawer locks the page scroll', async ({ page }) => {
      await openDrawerOnScrolledPage(page, locale);

      await expect(page.locator(SCROLL_LOCK)).toHaveCount(1);
      expect(
        await page.evaluate(() => getComputedStyle(document.documentElement).overflowY),
        'the lock must hide the page scrollbar track',
      ).toBe('hidden');
    });

    test('a wheel turn over the open drawer leaves the page behind it where it was', async ({
      page,
      browserName,
      isMobile,
    }) => {
      test.skip(
        browserName === WEBKIT && isMobile,
        'Playwright does not implement mouse.wheel in mobile WebKit; the next test holds the same lock there with the keyboard',
      );
      const before = await openDrawerOnScrolledPage(page, locale);

      await page.mouse.move(SMALL_PHONE.width / 2, SMALL_PHONE.height / 2);
      await page.mouse.wheel(0, WHEEL_PX);
      expect(
        await scrollOffsetsInWindow(page, SCROLL_OBSERVATION_WINDOW_MS),
        'the page behind the drawer moved',
      ).toEqual([before]);

      const drawer = await boxOf(page.locator(DRAWER), 'the open menu');
      const pageWidth = await page.evaluate(() => document.body.getBoundingClientRect().width);
      expect(drawer.x, 'the menu starts at the left edge').toBe(0);
      expect(drawer.width, 'the menu is as wide as the page').toBe(pageWidth);
      await page.mouse.move(SMALL_PHONE.width - 1, SMALL_PHONE.height / 2);
      await page.mouse.wheel(0, WHEEL_PX);
      expect(
        await scrollOffsetsInWindow(page, SCROLL_OBSERVATION_WINDOW_MS),
        'the page behind the reserved gutter moved',
      ).toEqual([before]);
    });

    test('a scroll key over the open drawer leaves the page behind it where it was', async ({
      page,
    }) => {
      await openAt320(page, locale);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.keyboard.press(SCROLL_KEY);
      await expect
        .poll(() => page.evaluate(() => window.scrollY), {
          message: 'the scroll key moves the page while the drawer is shut',
        })
        .toBeGreaterThan(0);

      const before = await openDrawerOnScrolledPage(page, locale);
      // A scroll key from a link inside the fixed drawer never reaches the page, lock or no
      // lock, so focus goes back to the body: only the lock then stands between key and page.
      await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
      await page.keyboard.press(SCROLL_KEY);
      expect(
        await scrollOffsetsInWindow(page, SCROLL_OBSERVATION_WINDOW_MS),
        'the page behind the drawer moved',
      ).toEqual([before]);
    });

    test('Tab cycles inside the open drawer and never reaches the page behind', async ({
      page,
      browserName,
    }) => {
      await openAt320(page, locale);
      await page.locator(DOCK_MENU).click();
      await expect(page.locator(DRAWER)).toHaveClass(/is-open/);

      const controls = await page.locator(DRAWER_ROWS).count();
      for (let step = 0; step < controls + 2; step++) {
        await page.keyboard.press(tabKey(browserName));
        const inside = await page.evaluate(
          (selector) => document.querySelector(selector)?.contains(document.activeElement),
          DRAWER,
        );
        expect(inside, `Tab ${step + 1} left the open drawer`).toBe(true);
      }
    });

    test('Escape closes the drawer, releases the lock and returns focus to the dock', async ({
      page,
    }) => {
      await openAt320(page, locale);
      const opener = page.locator(DOCK_MENU);
      await opener.click();
      await expect(page.locator(DRAWER)).toHaveClass(/is-open/);

      await page.keyboard.press('Escape');

      await expect(page.locator(DRAWER)).not.toHaveClass(/is-open/);
      await expect(page.locator(SCROLL_LOCK)).toHaveCount(0);
      await expect(opener).toBeFocused();
      await expect(opener).toHaveAttribute('aria-expanded', 'false');
    });
  });
}
