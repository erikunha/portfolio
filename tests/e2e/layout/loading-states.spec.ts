import { expectStableFor, heightOf, settleFrames, WIDTH } from '@/tests/e2e/_helpers/geometry';
import { holdBoundaries } from '@/tests/e2e/_helpers/held-boundaries';
import { withContext } from '@/tests/e2e/_helpers/manual-context';
import { freezeMotion } from '@/tests/e2e/_helpers/motion';
import { type Browser, expect, type Page, test } from '@/tests/e2e/_helpers/test';

const WIDTHS = [
  WIDTH.PHONE_NARROW,
  WIDTH.PHONE_ANDROID,
  WIDTH.PHONE,
  WIDTH.TABLET_SMALL,
  WIDTH.TABLET,
  WIDTH.LAPTOP,
  WIDTH.DESKTOP,
] as const;
const FEED_WIDTHS = [WIDTH.PHONE, WIDTH.TABLET, WIDTH.DESKTOP] as const;
const VIEWPORT_HEIGHT = 900;
const SUBPIXEL_PX = 1;
const PENDING_DATA = '#sec-live-metrics [aria-busy="true"]';
const PENDING_FEED = '[data-col="channel-loading"]';
const LOADING_COPY = /fetch|loading|load|buscando|carregando/i;
const HOME_PATHS = ['/', '/pt'] as const;
const LINKS_PATHS = ['/links', '/links/en'] as const;

type Pair = { name: string; fallback: string[]; resolved: string[]; tolerance: number };

const HOME_PAIRS: Pair[] = [
  {
    name: 'Lighthouse block',
    fallback: ['#sec-live-perf'],
    resolved: ['#sec-live-perf'],
    tolerance: 0,
  },
  {
    name: 'shell',
    fallback: ['.shell-loading'],
    resolved: ['.interactive-shell'],
    tolerance: 0.25,
  },
  {
    name: 'contact form',
    fallback: ['.contact-loading'],
    resolved: ['.contact-shell'],
    tolerance: 0.25,
  },
];
const FEED_PAIRS: Pair[] = [
  {
    name: 'feed columns',
    fallback: ['[data-col="channel-loading"]', '[data-col="history-loading"]'],
    resolved: ['[data-col="channel"]', '[data-col="history"]'],
    tolerance: 0.25,
  },
];

async function heights(page: Page, groups: string[][]) {
  return Promise.all(
    groups.map(async (selectors) => {
      const each = await Promise.all(selectors.map((selector) => heightOf(page, selector)));
      return each.reduce((sum, height) => sum + height, 0);
    }),
  );
}

async function measure(
  browser: Browser,
  baseURL: string | undefined,
  path: string,
  width: number,
  pairs: Pair[],
) {
  const options = {
    viewport: { width, height: VIEWPORT_HEIGHT },
    ...(baseURL ? { baseURL } : {}),
  };

  const fallback = await withContext(browser, options, async (held) => {
    await freezeMotion(held);
    await holdBoundaries(held);
    const heldPage = await held.newPage();
    await heldPage.goto(path);
    return heights(
      heldPage,
      pairs.map((pair) => pair.fallback),
    );
  });

  const resolved = await withContext(browser, options, async (live) => {
    await freezeMotion(live);
    const livePage = await live.newPage();
    await livePage.goto(path);
    await expect(livePage.locator(PENDING_DATA)).toHaveCount(0);
    await expect(livePage.locator(PENDING_FEED)).toHaveCount(0);
    await expectStableFor(() =>
      heights(
        livePage,
        pairs.map((pair) => pair.resolved),
      ),
    );
    await settleFrames(livePage);
    return heights(
      livePage,
      pairs.map((pair) => pair.resolved),
    );
  });

  return pairs.map((pair, index) => ({
    pair,
    fallback: fallback[index] ?? 0,
    resolved: resolved[index] ?? 0,
  }));
}

function expectReserved(measured: Awaited<ReturnType<typeof measure>>, where: string): void {
  for (const { pair, fallback, resolved } of measured) {
    const gap = Math.abs(resolved - fallback);
    const limit = pair.tolerance === 0 ? SUBPIXEL_PX : resolved * pair.tolerance;
    expect
      .soft(gap, `${where} ${pair.name}: loading ${fallback}, resolved ${resolved}`)
      .toBeLessThan(limit);
  }
}

test.describe('a loading fallback reserves the height of what replaces it', () => {
  test.setTimeout(120_000);

  for (const path of HOME_PATHS) {
    for (const width of WIDTHS) {
      test(`${path} at ${width}px: Lighthouse block, shell and contact form hold their final room`, async ({
        browser,
        baseURL,
      }) => {
        expectReserved(
          await measure(browser, baseURL, path, width, HOME_PAIRS),
          `${path} ${width}px`,
        );
      });
    }
  }

  for (const path of LINKS_PATHS) {
    for (const width of FEED_WIDTHS) {
      test(`${path} at ${width}px: the feed skeleton is as tall as the channel card and history`, async ({
        browser,
        baseURL,
      }) => {
        expectReserved(
          await measure(browser, baseURL, path, width, FEED_PAIRS),
          `${path} ${width}px`,
        );
      });
    }
  }
});

async function visibleLoadingStatuses(page: Page) {
  return page.locator('[role="status"]:visible', { hasText: LOADING_COPY }).count();
}

test.describe('without JavaScript a loading state is not left running', () => {
  test.use({ javaScriptEnabled: false });

  for (const path of [...HOME_PATHS, ...LINKS_PATHS]) {
    test(`${path} shows no status that says it is still loading`, async ({ page }) => {
      await page.goto(path);
      expect(
        await visibleLoadingStatuses(page),
        'a streamed section never resolves without a script, so its loading line must not be shown or announced',
      ).toBe(0);
    });
  }

  test('the island placeholders leave the accessibility tree', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('status', { name: 'Loading interactive shell' })).toHaveCount(0);
    await expect(page.getByRole('status', { name: 'Loading contact form' })).toHaveCount(0);
  });
});
