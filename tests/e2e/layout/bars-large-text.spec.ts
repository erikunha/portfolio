import { settleFrames, WIDTH } from '@/tests/e2e/_helpers/geometry';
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
const DRAWER = '#section-drawer';
const PAGE_CONTROLS = 'main :is(a[href], button, input):visible';

const DOUBLE_TEXT = 200;
const TEXT_SIZES = Array.from({ length: 21 }, (_, step) => 100 + step * 5);
const SHARE_LEFT_FOR_THE_PAGE = 0.5;
const ROWS_WHEN_CROWDED = [3, 2];
const ONE_ROW = [5];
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

function shareLeftForThePage(page: Page): Promise<number> {
  return page.evaluate((bars) => {
    const covered = new Set<number>();
    for (const bar of document.querySelectorAll(bars)) {
      const box = bar.getBoundingClientRect();
      const top = Math.max(0, Math.floor(box.top));
      const bottom = Math.min(window.innerHeight, Math.ceil(box.bottom));
      for (let y = top; y < bottom; y += 1) covered.add(y);
    }
    return 1 - covered.size / window.innerHeight;
  }, `${STATUS_BAR}, ${TITLE_BAR}, ${DOCK}`);
}

function dockRows(page: Page): Promise<number[]> {
  return page.locator(DOCK_ENTRIES).evaluateAll((entries) => {
    const rows = new Map<number, number>();
    for (const entry of entries) {
      const top = Math.round(entry.getBoundingClientRect().top);
      rows.set(top, (rows.get(top) ?? 0) + 1);
    }
    return [...rows.entries()].sort(([a], [b]) => a - b).map(([, count]) => count);
  });
}

function cutLabels(page: Page): Promise<string[]> {
  return page.locator(DOCK_ENTRIES).evaluateAll((entries) =>
    entries
      .filter((entry) => {
        const box = entry.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(entry);
        return [...range.getClientRects(), box].some(
          (rect) =>
            rect.left < Math.max(0, box.left) - 1 ||
            rect.right > Math.min(window.innerWidth, box.right) + 1 ||
            rect.top < Math.max(0, box.top) - 1 ||
            rect.bottom > Math.min(window.innerHeight, box.bottom) + 1,
        );
      })
      .map((entry) => entry.textContent ?? ''),
  );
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

    test(`at twice the text size the bars leave half of the screen to the page at ${where}`, {
      tag: '@cross-browser',
    }, async ({ page }) => {
      await openAt(page, viewport, path, DOUBLE_TEXT);
      await scrollTo(page, SCROLLED_PX);

      await expect
        .poll(() => shareLeftForThePage(page))
        .toBeGreaterThanOrEqual(SHARE_LEFT_FOR_THE_PAGE);
      await expect(page.locator(TITLE_BAR)).not.toBeInViewport();
      await expect(page.locator(STATUS_BAR)).toBeHidden();
    });

    test(`at twice the text size the bottom bar is two whole rows and opens the menu at ${where}`, {
      tag: '@cross-browser',
    }, async ({ page }) => {
      await openAt(page, viewport, path, DOUBLE_TEXT);

      await expect.poll(() => dockRows(page)).toEqual(ROWS_WHEN_CROWDED);
      expect(await cutLabels(page)).toEqual([]);
      await page.locator(DOCK_MENU).click();
      await expect(page.locator(DRAWER)).toBeVisible();
    });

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

    test(`at twice the text size the title bar comes back for the keyboard at ${where}`, {
      tag: '@cross-browser',
    }, async ({ page }) => {
      await openAt(page, viewport, path, DOUBLE_TEXT);
      await scrollTo(page, SCROLLED_PX);

      await page.locator(TITLE_MENU).focus();

      await expect(page.locator(TITLE_MENU)).toBeInViewport({ ratio: 1 });
    });

    test(`the bottom bar is one row or two, with room for it, at every text size at ${where}`, {
      tag: '@cross-browser',
    }, async ({ page }) => {
      await openAt(page, viewport, path, 100);

      for (const percent of TEXT_SIZES) {
        await setTextSize(page, percent);
        const rows = await dockRows(page);
        expect([ONE_ROW, ROWS_WHEN_CROWDED], `rows at ${percent}%`).toContainEqual(rows);
        expect(await page.locator(STATUS_BAR).isVisible(), `status row at ${percent}%`).toBe(
          rows.length === ONE_ROW.length,
        );
        expect(await roomMissingFor(page), `room at ${percent}%`).toEqual([]);
        expect(await cutLabels(page), `labels at ${percent}%`).toEqual([]);
      }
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
