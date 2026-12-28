import { parse } from 'postcss';
import {
  expectStableFor,
  heightOf,
  settleFrames,
  VIEWPORTS,
  WIDTH,
} from '@/tests/e2e/_helpers/geometry';
import { DOCK_MENU, STATUS_BAR, waitForHydration } from '@/tests/e2e/_helpers/hydration';
import {
  DEFAULT_TEXT,
  DOUBLE_TEXT,
  HOME_PATHS,
  openAt,
  SCROLLED_PX,
  SHARE_LEFT_FOR_THE_PAGE,
  scrollTo,
  setTextSize,
  shareLeftForThePage,
} from '@/tests/e2e/_helpers/large-text';
import { drainRoutes } from '@/tests/e2e/_helpers/routes';
import { expect, type Page, test } from '@/tests/e2e/_helpers/test';

const PHONES = [
  { width: WIDTH.PHONE_NARROW, height: 568 },
  { width: WIDTH.PHONE_COMPACT, height: 667 },
  { width: WIDTH.PHONE, height: 844 },
  { width: WIDTH.PHONE_WIDE, height: 800 },
] as const;
const WIDE_PHONE = { width: WIDTH.ZOOM_200_SMALL, height: 800 };
const WITHOUT_CONTAINER_QUERIES = [PHONES[0], PHONES[3], VIEWPORTS.ZOOM_200_SMALL];
const PHONE_CASES = PHONES.flatMap((viewport) =>
  HOME_PATHS.map((path) => ({
    viewport,
    path,
    where: `${viewport.width}x${viewport.height} on ${path}`,
  })),
);
const LOOSE_BAR_VIEWPORTS = [...PHONES, VIEWPORTS.ZOOM_200_SMALL];

const TITLE_BAR = '.mobile-title-bar';
const TITLE_MENU = '.mobile-title-bar .menu-trigger';
const DOCK = '.dock';
const DOCK_ENTRIES = '.dock > :is(a, button)';
const TO_TOP = '.to-top-btn';
const DRAWER = '#section-drawer';
const PAGE_CONTROLS = 'main :is(a[href], button, input):visible';
const NOTICE = '.offline-notice';
const BAR_CONTROLS = `:is(${STATUS_BAR}, ${TITLE_BAR}, ${DOCK}) :is(a, button):visible`;
const SAMPLES_ACROSS_A_CONTROL = [0.1, 0.5, 0.9];

const TEXT_WITH_PINNED_BARS = 125;
const TEXT_SIZES = Array.from({ length: 21 }, (_, step) => 100 + step * 5);
const SIZES_PER_BAND = Math.ceil(TEXT_SIZES.length / 2);
const TEXT_BANDS = [TEXT_SIZES.slice(0, SIZES_PER_BAND), TEXT_SIZES.slice(SIZES_PER_BAND)];
const ROWS_WHEN_CROWDED = [3, 2];
const ONE_ROW = [5];
const SUBPIXEL_PX = 1;
const CONTROL_SAMPLE_STEP = 4;
const SURVIVING_ENTRIES = 2;
const DOCK_ENTRY_COUNT = 5;
const TIGHTEST_SPACING_AT_NORMAL_TEXT = -0.0301;
const LOOSEST_SPACING_WHEN_CRAMPED = -0.059;

test.afterEach(async ({ page }) => {
  await drainRoutes(page);
});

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
            rect.right > Math.min(document.documentElement.clientWidth, box.right) + 1 ||
            rect.top < Math.max(0, box.top) - 1 ||
            rect.bottom > Math.min(window.innerHeight, box.bottom) + 1,
        );
      })
      .map((entry) => entry.textContent ?? ''),
  );
}

function labelSpacing(page: Page): Promise<number> {
  return page.locator(DOCK_MENU).evaluate((label) => {
    const { letterSpacing, fontSize } = getComputedStyle(label);
    return Number.parseFloat(letterSpacing) / Number.parseFloat(fontSize);
  });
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

async function dropContainerQueries(page: Page): Promise<() => number> {
  let dropped = 0;
  await page.route('**/*.css*', async (route) => {
    const response = await route.fetch();
    const sheet = parse(await response.text());
    sheet.walkAtRules('container', (rule) => {
      dropped += 1;
      rule.remove();
    });
    sheet.walkAtRules('supports', (rule) => {
      if (!rule.params.includes('container-type')) return;
      dropped += 1;
      if (rule.params.startsWith('not')) rule.replaceWith(rule.nodes ?? []);
      else rule.remove();
    });
    sheet.walkDecls(/^container(-type|-name)?$/, (declaration) => {
      declaration.remove();
    });
    await route.fulfill({ response, body: sheet.toString() });
  });
  return () => dropped;
}

function containerRulesLoaded(page: Page): Promise<number> {
  return page.evaluate(() => {
    const count = (rules: CSSRuleList): number =>
      [...rules].reduce(
        (found, rule) =>
          found +
          (rule.constructor.name === 'CSSContainerRule' ? 1 : 0) +
          ('cssRules' in rule ? count(rule.cssRules as CSSRuleList) : 0),
        0,
      );
    return [...document.styleSheets].reduce((found, sheet) => found + count(sheet.cssRules), 0);
  });
}

function scrollRoom(page: Page, edge: 'Top' | 'Bottom'): Promise<number> {
  return page.evaluate(
    (side) => Number.parseFloat(getComputedStyle(document.documentElement)[`scrollPadding${side}`]),
    edge,
  );
}

function dockHeight(page: Page): Promise<number> {
  return page.locator(DOCK).evaluate((dock) => dock.getBoundingClientRect().height);
}

function barBoxes(page: Page): Promise<number[][]> {
  return page
    .locator(`${STATUS_BAR}, ${TITLE_BAR}, ${TITLE_BAR} :is(a, button), ${DOCK}, ${DOCK_ENTRIES}`)
    .evaluateAll((parts) =>
      parts.map((part) => {
        const box = part.getBoundingClientRect();
        return [box.x, box.y, box.width, box.height].map(Math.round);
      }),
    );
}

for (const viewport of WITHOUT_CONTAINER_QUERIES) {
  for (const path of HOME_PATHS) {
    const where = `${viewport.width}x${viewport.height} on ${path}`;

    test(`without container queries large text keeps the pinned header and the menu at ${where}`, {
      tag: '@cross-browser',
    }, async ({ page }) => {
      const dropped = await dropContainerQueries(page);
      await openAt(page, viewport, path, DEFAULT_TEXT);
      expect(dropped()).toBeGreaterThan(0);
      expect(await containerRulesLoaded(page)).toBe(0);
      const normal = {
        dock: await dockHeight(page),
        above: await scrollRoom(page, 'Top'),
        below: await scrollRoom(page, 'Bottom'),
      };

      await setTextSize(page, DOUBLE_TEXT);
      await scrollTo(page, SCROLLED_PX);

      await expect(page.locator(STATUS_BAR)).toBeInViewport({ ratio: 1 });
      await expect(page.locator(TITLE_BAR)).toBeInViewport({ ratio: 1 });
      await expect(page.locator(TITLE_MENU)).toBeInViewport({ ratio: 1 });
      expect(await dockRows(page)).toEqual(ONE_ROW);
      expect(Math.abs((await dockHeight(page)) - 2 * normal.dock)).toBeLessThanOrEqual(SUBPIXEL_PX);
      expect(Math.abs((await scrollRoom(page, 'Top')) - 2 * normal.above)).toBeLessThanOrEqual(
        SUBPIXEL_PX,
      );
      expect(Math.abs((await scrollRoom(page, 'Bottom')) - 2 * normal.below)).toBeLessThanOrEqual(
        SUBPIXEL_PX,
      );
      await waitForHydration(page, DOCK_MENU);
      await page.locator(TITLE_MENU).click();
      await expect(page.locator(DRAWER)).toBeVisible();
    });
  }
}

test(`at normal text size the bars are the same without container queries at ${PHONES[0].width}px`, {
  tag: '@cross-browser',
}, async ({ page }) => {
  await openAt(page, PHONES[0], HOME_PATHS[0], DEFAULT_TEXT);
  const withQueries = await barBoxes(page);
  const dropped = await dropContainerQueries(page);

  await openAt(page, PHONES[0], HOME_PATHS[0], DEFAULT_TEXT);

  expect(dropped()).toBeGreaterThan(0);
  expect(await barBoxes(page)).toEqual(withQueries);
});

for (const path of HOME_PATHS) {
  test(`at twice the text size a wide phone keeps one whole row with the menu at ${WIDE_PHONE.width}px on ${path}`, {
    tag: '@cross-browser',
  }, async ({ page }) => {
    await openAt(page, WIDE_PHONE, path, DOUBLE_TEXT);

    await expect.poll(() => dockRows(page)).toEqual(ONE_ROW);
    expect(await cutLabels(page)).toEqual([]);
    expect(await roomMissingFor(page)).toEqual([]);
    await expect(page.locator(DOCK_MENU)).toBeInViewport({ ratio: 1 });
    await waitForHydration(page, DOCK_MENU);
    await page.locator(DOCK_MENU).click();
    await expect(page.locator(DRAWER)).toBeVisible();
  });
}

test('double text on the narrowest phone uses the tightest label spacing', {
  tag: '@cross-browser',
}, async ({ page }) => {
  await openAt(page, PHONES[0], HOME_PATHS[1], DOUBLE_TEXT);

  expect(await labelSpacing(page)).toBeLessThanOrEqual(LOOSEST_SPACING_WHEN_CRAMPED);
});

for (const { viewport, path, where } of PHONE_CASES) {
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
    await expect(page.locator(DOCK_MENU)).toBeInViewport({ ratio: 1 });
    await waitForHydration(page, DOCK_MENU);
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
      await expect
        .poll(() =>
          control.evaluate((element, dock) => {
            element.scrollIntoView({ block: 'end', behavior: 'instant' });
            (element as HTMLElement).focus({ preventScroll: true });
            const dockEdge = document.querySelector(dock)?.getBoundingClientRect().top;
            return element.getBoundingClientRect().bottom - (dockEdge ?? Number.NaN);
          }, DOCK),
        )
        .toBeLessThanOrEqual(SUBPIXEL_PX);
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
    expect(
      Math.abs((await page.evaluate(() => window.scrollY)) - SCROLLED_PX),
      'the reader keeps the place in the page',
    ).toBeLessThanOrEqual(await scrollRoom(page, 'Top'));
  });

  for (const band of TEXT_BANDS) {
    test(`the bottom bar is one row or two, with room for it, from ${band[0]}% to ${band.at(-1)}% text at ${where}`, {
      tag: '@cross-browser',
    }, async ({ page }) => {
      await openAt(page, viewport, path, 100);

      for (const percent of band) {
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
}

for (const viewport of PHONES) {
  test(`at normal text size the bottom bar keeps its label spacing at ${viewport.width}px`, {
    tag: '@cross-browser',
  }, async ({ page }) => {
    await openAt(page, viewport, HOME_PATHS[1], DEFAULT_TEXT);

    expect(await labelSpacing(page)).toBeGreaterThanOrEqual(TIGHTEST_SPACING_AT_NORMAL_TEXT);
  });

  test(`at normal text size the header stays with the reader at ${viewport.width}px`, {
    tag: '@cross-browser',
  }, async ({ page }) => {
    await openAt(page, viewport, HOME_PATHS[0], DEFAULT_TEXT);
    await scrollTo(page, SCROLLED_PX);

    await expect(page.locator(TITLE_BAR)).toBeInViewport({ ratio: 1 });
    await expect(page.locator(STATUS_BAR)).toBeInViewport({ ratio: 1 });
  });

  test(`at normal text size a focused title bar stays under the status bar at ${viewport.width}px`, {
    tag: '@cross-browser',
  }, async ({ page }) => {
    await openAt(page, viewport, HOME_PATHS[0], DEFAULT_TEXT);
    await scrollTo(page, SCROLLED_PX);
    const barTop = () => page.locator(TITLE_BAR).evaluate((bar) => bar.getBoundingClientRect().top);
    const stuck = await barTop();
    expect(stuck).toBeGreaterThan(0);

    await page.locator(TITLE_MENU).focus();
    await settleFrames(page);

    expect(await barTop()).toBe(stuck);
    expect(await page.evaluate(() => window.scrollY)).toBe(SCROLLED_PX);
  });
}

for (const { viewport, percent } of [
  { viewport: PHONES[2], percent: TEXT_WITH_PINNED_BARS },
  { viewport: VIEWPORTS.DESKTOP, percent: DOUBLE_TEXT },
]) {
  test(`the room above a jump target grows with the text at ${viewport.width}px`, {
    tag: '@cross-browser',
  }, async ({ page }) => {
    await openAt(page, viewport, HOME_PATHS[0], DEFAULT_TEXT);
    const before = await scrollRoom(page, 'Top');
    expect(before).toBeGreaterThan(0);

    await setTextSize(page, percent);

    expect(
      Math.abs((await scrollRoom(page, 'Top')) - (before * percent) / 100),
    ).toBeLessThanOrEqual(SUBPIXEL_PX);
  });
}

test(`once the title bar scrolls away a jump target keeps only the gap at ${PHONES[2].width}px`, {
  tag: '@cross-browser',
}, async ({ page }) => {
  await openAt(page, PHONES[2], HOME_PATHS[0], 100);
  const barsBottom = await page
    .locator(TITLE_BAR)
    .evaluate((bar) => bar.getBoundingClientRect().bottom);
  const gap = (await scrollRoom(page, 'Top')) - barsBottom;
  expect(gap).toBeGreaterThan(0);

  await setTextSize(page, DOUBLE_TEXT);

  expect(Math.abs((await scrollRoom(page, 'Top')) - 2 * gap)).toBeLessThanOrEqual(SUBPIXEL_PX);
});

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

function controlsUnderNotice(page: Page, controls: string): Promise<string[]> {
  return page.locator(controls).evaluateAll(
    (found, { samples, notice }) =>
      found
        .filter((control) => {
          const box = control.getBoundingClientRect();
          return samples.some((across) =>
            samples.some((down) =>
              document
                .elementFromPoint(box.left + box.width * across, box.top + box.height * down)
                ?.closest(notice),
            ),
          );
        })
        .map((control) => control.getAttribute('aria-label') ?? control.textContent ?? ''),
    { samples: SAMPLES_ACROSS_A_CONTROL, notice: NOTICE },
  );
}

function noticeDropFromPinnedPlace(page: Page): Promise<number> {
  return page.locator(NOTICE).evaluate((notice) => {
    const root = getComputedStyle(document.documentElement);
    const bars = Number.parseFloat(root.getPropertyValue('--mobile-bars-rems'));
    return notice.getBoundingClientRect().top - bars * Number.parseFloat(root.fontSize);
  });
}

function noticeIsOnTop(page: Page): Promise<boolean> {
  return page.locator(NOTICE).evaluate((notice) => {
    const box = notice.getBoundingClientRect();
    return notice.contains(
      document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2),
    );
  });
}

for (const viewport of LOOSE_BAR_VIEWPORTS) {
  for (const path of HOME_PATHS) {
    const where = `${viewport.width}x${viewport.height} on ${path}`;

    test(`at twice the text size the offline notice covers no control at ${where}`, {
      tag: '@cross-browser',
    }, async ({ page, context }) => {
      await openAt(page, viewport, path, DOUBLE_TEXT);

      await context.setOffline(true);

      await expect(page.locator(NOTICE)).not.toBeEmpty();
      await expect(page.locator(NOTICE)).toBeInViewport({ ratio: 1 });
      expect(await controlsUnderNotice(page, `${BAR_CONTROLS}, ${PAGE_CONTROLS}`)).toEqual([]);

      await scrollTo(page, SCROLLED_PX);
      await expect(page.locator(NOTICE)).not.toBeInViewport();
      await page.locator(TITLE_MENU).focus();
      await settleFrames(page);

      await expect(page.locator(TITLE_MENU)).toBeInViewport({ ratio: 1 });
      expect(await controlsUnderNotice(page, BAR_CONTROLS)).toEqual([]);
    });
  }
}

for (const percent of [DEFAULT_TEXT, TEXT_WITH_PINNED_BARS]) {
  test(`with pinned bars at ${percent}% text the offline notice keeps its place under them at ${PHONES[2].width}px`, {
    tag: '@cross-browser',
  }, async ({ page, context }) => {
    await openAt(page, PHONES[2], HOME_PATHS[0], percent);
    await expectStableFor(() => heightOf(page, 'body'));
    const height = await heightOf(page, 'body');
    await context.setOffline(true);
    await expect(page.locator(NOTICE)).not.toBeEmpty();
    expect(await heightOf(page, 'body'), 'the notice does not move the page').toBe(height);

    for (const top of [0, SCROLLED_PX]) {
      await scrollTo(page, top);
      await expect(page.locator(NOTICE)).toBeInViewport({ ratio: 1 });
      expect(
        Math.abs(await noticeDropFromPinnedPlace(page)),
        `place at scroll ${top}`,
      ).toBeLessThanOrEqual(SUBPIXEL_PX);
      expect(await controlsUnderNotice(page, BAR_CONTROLS)).toEqual([]);
      expect(await noticeIsOnTop(page), `on top of the page at scroll ${top}`).toBe(true);
    }
  });
}

for (const viewport of [PHONES[0], PHONES[3]]) {
  test(`without container queries the offline notice keeps its place under the pinned bars at ${viewport.width}px`, {
    tag: '@cross-browser',
  }, async ({ page, context }) => {
    const dropped = await dropContainerQueries(page);
    await openAt(page, viewport, HOME_PATHS[0], DOUBLE_TEXT);
    expect(dropped()).toBeGreaterThan(0);

    await context.setOffline(true);
    await expect(page.locator(NOTICE)).not.toBeEmpty();
    await scrollTo(page, SCROLLED_PX);
    await page.locator(TITLE_MENU).focus();
    await settleFrames(page);

    expect(Math.abs(await noticeDropFromPinnedPlace(page))).toBeLessThanOrEqual(SUBPIXEL_PX);
    expect(await controlsUnderNotice(page, BAR_CONTROLS)).toEqual([]);
  });
}
