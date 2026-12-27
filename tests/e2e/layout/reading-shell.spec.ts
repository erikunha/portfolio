import { READING_PATHS, readingViews } from '@/content/reading-views';
import { SITE_LOCALE } from '@/content/site-locale';
import { VIEWPORTS, WIDTH } from '@/tests/e2e/_helpers/geometry';
import { gotoSettled } from '@/tests/e2e/_helpers/streamed';
import { tabKey } from '@/tests/e2e/_helpers/tab-key';
import { expect, type Page, test } from '@/tests/e2e/_helpers/test';

const DESKTOP = { width: WIDTH.DESKTOP, height: 800 };
const PHONE = VIEWPORTS.PHONE;
const HEADERS = [
  { viewport: DESKTOP, selector: '.desktop-topbar' },
  { viewport: PHONE, selector: '.mobile-title-bar' },
];
const CENTER_TOLERANCE_PX = 1;
const CV_PRINT_REGRESSION_CEILING = 10;
const MAX_PRINT_PAGES = {
  summary: { '': 1, '/pt': 1 },
  cv: { '': CV_PRINT_REGRESSION_CEILING, '/pt': CV_PRINT_REGRESSION_CEILING },
} as const;
const PDF_PAGE_PATTERN = /\/Type\s*\/Page[^s]/g;
const MAIN = 'main#main-content';

const PAIRS = [
  { path: READING_PATHS.summary, home: '/', locale: SITE_LOCALE.en },
  { path: READING_PATHS.cv, home: '/', locale: SITE_LOCALE.en },
  { path: `/pt${READING_PATHS.summary}`, home: '/pt', locale: SITE_LOCALE.pt },
  { path: `/pt${READING_PATHS.cv}`, home: '/pt', locale: SITE_LOCALE.pt },
];

type Box = { name: string; x: number; y: number; width: number; height: number };

async function headerFingerprint(page: Page, selector: string) {
  return page.locator(selector).evaluate((bar) => {
    const strip = (node: Element) => {
      const clone = node.cloneNode(true) as Element;
      for (const placeholder of clone.querySelectorAll('template')) placeholder.remove();
      const comments = document.createTreeWalker(clone, NodeFilter.SHOW_COMMENT);
      const streamMarkers: Node[] = [];
      while (comments.nextNode()) streamMarkers.push(comments.currentNode);
      for (const marker of streamMarkers) marker.parentNode?.removeChild(marker);
      for (const marked of clone.querySelectorAll('[aria-current]')) {
        marked.removeAttribute('aria-current');
      }
      for (const link of clone.querySelectorAll('[data-lang-switch] a')) {
        link.setAttribute('href', link.getAttribute('hreflang') ?? '');
      }
      return clone.outerHTML.replace(/\s+/g, ' ');
    };
    const boxes: Box[] = Array.from(bar.querySelectorAll('a, button')).map((control) => {
      const rect = control.getBoundingClientRect();
      return {
        name: control.getAttribute('aria-label') ?? control.textContent?.trim() ?? '',
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      };
    });
    return { html: strip(bar), boxes };
  });
}

test.describe('reading views share the home header', { tag: '@cross-browser' }, () => {
  for (const { path, home } of PAIRS) {
    test(`${path} renders the home topbar at 1280`, async ({ page }) => {
      await page.setViewportSize(DESKTOP);
      await gotoSettled(page, home);
      const expected = await headerFingerprint(page, '.desktop-topbar');
      await gotoSettled(page, path);
      await expect(page.locator('.desktop-topbar')).toBeVisible();
      const actual = await headerFingerprint(page, '.desktop-topbar');
      expect(actual.boxes.map((box) => box.name)).toEqual(expected.boxes.map((box) => box.name));
      expect(actual.boxes).toEqual(expected.boxes);
      expect(actual.html).toBe(expected.html);
      await expect(page.locator('.reading-bar')).toHaveCount(0);
    });

    test(`${path} renders the home title bar at 390 with the switch centered`, async ({ page }) => {
      await page.setViewportSize(PHONE);
      await gotoSettled(page, home);
      const expected = await headerFingerprint(page, '.mobile-title-bar');
      await gotoSettled(page, path);
      const bar = page.locator('.mobile-title-bar');
      await expect(bar).toBeVisible();
      const actual = await headerFingerprint(page, '.mobile-title-bar');
      expect(actual.boxes).toEqual(expected.boxes);
      expect(actual.html).toBe(expected.html);
      const toggle = bar.locator('[data-lang-switch]');
      const [barBox, switchBox] = await Promise.all([bar.boundingBox(), toggle.boundingBox()]);
      if (!barBox || !switchBox) throw new Error('the bar and the switch must both render a box');
      expect(
        Math.abs(switchBox.x + switchBox.width / 2 - (barBox.x + barBox.width / 2)),
      ).toBeLessThanOrEqual(CENTER_TOLERANCE_PX);
      await expect(page.getByRole('navigation', { name: /primary|principal/ })).toBeVisible();
    });

    for (const { viewport, selector } of HEADERS) {
      test(`${path} header pixels match the home header at ${viewport.width}`, async ({ page }) => {
        await page.setViewportSize(viewport);
        const capture = async (url: string) => {
          await gotoSettled(page, url);
          const bar = page.locator(selector);
          await expect(bar).toBeVisible();
          const clip = await bar.boundingBox();
          if (!clip) throw new Error(`${selector} must render a box`);
          return page.screenshot({ clip, animations: 'disabled', caret: 'hide' });
        };
        const expected = await capture(home);
        const actual = await capture(path);
        expect(actual.equals(expected), `${selector} at ${viewport.width}`).toBe(true);
      });
    }

    test(`${path} has one h1, one main, one skip link and one banner`, async ({ page }) => {
      await gotoSettled(page, path);
      await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
      await expect(page.locator(MAIN)).toHaveCount(1);
      await expect(page.locator('a.skip-to-content')).toHaveCount(1);
      await expect(page.getByRole('banner')).toHaveCount(1);
    });
  }

  test('the skip link is the first tab stop and moves focus to the main landmark', async ({
    page,
    browserName,
  }) => {
    await gotoSettled(page, READING_PATHS.summary);
    await page.keyboard.press(tabKey(browserName));
    const skip = page.locator('a.skip-to-content');
    await expect(skip).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator(MAIN)).toBeFocused();
  });

  test('the language switch in the header swaps between the two languages', async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await gotoSettled(page, READING_PATHS.cv);
    const bar = page.locator('.desktop-topbar [data-lang-switch]');
    await expect(bar.locator('a[aria-current="page"]')).toHaveAttribute('href', READING_PATHS.cv);
    await bar.locator(`a[href="/pt${READING_PATHS.cv}"]`).click();
    await page.waitForURL(`**/pt${READING_PATHS.cv}`);
    await expect(
      page.locator('.desktop-topbar [data-lang-switch] a[aria-current="page"]'),
    ).toHaveAttribute('href', `/pt${READING_PATHS.cv}`);
  });

  for (const { path, locale } of PAIRS) {
    test(`${path} keeps no print action and the sibling reading link in the page body`, async ({
      page,
    }) => {
      await gotoSettled(page, path);
      await expect(page.locator(MAIN).getByRole('button')).toHaveCount(0);
      const sibling = path.endsWith(READING_PATHS.summary)
        ? readingViews[locale].cv.path
        : readingViews[locale].summary.path;
      await expect(page.locator(MAIN).locator(`a[href="${sibling}"]`).first()).toBeVisible();
    });
  }
});

test.describe('print hides the shell', { tag: '@cross-browser' }, () => {
  for (const { path } of PAIRS) {
    test(`${path} prints without the shell chrome`, async ({ page }) => {
      await page.setViewportSize(DESKTOP);
      await gotoSettled(page, path);
      await expect(page.locator('body > canvas')).toHaveCount(1);
      await page.emulateMedia({ media: 'print' });
      const hidden = [
        '.desktop-topbar',
        '.mobile-title-bar',
        '.status-bar',
        '.dock',
        '.section-menu',
        '.menu-scrim',
        '.to-top-btn',
        '.pos-meter',
        '.crt-vignette',
        '.crt-scanlines',
        '.crt-mask',
        '.crt-noise',
        '.crt-flicker',
        '.crt-scan-beam',
        'a.skip-to-content',
        'body > canvas',
      ];
      for (const selector of hidden) {
        const nodes = await page.locator(selector).all();
        expect(nodes.length, `${selector} renders in the page`).toBeGreaterThan(0);
        for (const node of nodes) {
          await expect(node, selector).toBeHidden();
        }
      }
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    });
  }

  for (const [name, byPrefix] of Object.entries(MAX_PRINT_PAGES)) {
    for (const [prefix, expected] of Object.entries(byPrefix)) {
      test(`${prefix}/${name} prints on at most ${expected} A4 page${expected === 1 ? '' : 's'}`, async ({
        page,
        browserName,
      }) => {
        test.skip(
          browserName !== 'chromium',
          'page.pdf is implemented for Chromium only in Playwright; the shell-hidden check above runs on every project',
        );
        await page.setViewportSize(DESKTOP);
        await gotoSettled(page, `${prefix}/${name}`);
        await page.emulateMedia({ media: 'print' });
        const pdf = await page.pdf({ preferCSSPageSize: true });
        const pages = pdf.toString('latin1').match(PDF_PAGE_PATTERN) ?? [];
        expect(pages.length).toBeGreaterThan(0);
        expect(
          pages.length,
          'the ceiling guards against print CSS regressions (shell, rain or chrome printing, a layout that explodes), not against content length',
        ).toBeLessThanOrEqual(expected);
      });
    }
  }
});
