import { boxOf, settleFrames, WIDTH } from '@/tests/e2e/_helpers/geometry';
import { lastLineOrphansIn } from '@/tests/e2e/_helpers/line-words';
import { freezeMotion } from '@/tests/e2e/_helpers/motion';
import { gotoSettled } from '@/tests/e2e/_helpers/streamed';
import { expect, type Page, test } from '@/tests/e2e/_helpers/test';
import { revealToTop } from '@/tests/e2e/_helpers/to-top';
import { ORPHAN_MAX_CHARS } from '@/tests/e2e/_helpers/words';

const VIEWPORT_HEIGHT = 844;
const ROUNDING_PX = 1;
const PHONE_WIDTHS = [WIDTH.PHONE_NARROW, WIDTH.PHONE_COMPACT, WIDTH.PHONE] as const;
const DOCK_WIDTHS = [...PHONE_WIDTHS, WIDTH.TABLET] as const;
const NO_BUTTON_WIDTHS = [WIDTH.TABLET, WIDTH.DESKTOP] as const;
const SPACING_PROBE = 'data-spacing-probe';

async function tokenPx(page: Page, token: string): Promise<number> {
  return page.evaluate(
    ([name, attribute]) => {
      const probe = document.createElement('div');
      probe.setAttribute(String(attribute), '');
      probe.style.cssText = `position:absolute;visibility:hidden;height:var(${name})`;
      document.body.append(probe);
      const px = probe.getBoundingClientRect().height;
      probe.remove();
      return px;
    },
    [token, SPACING_PROBE] as const,
  );
}

async function openAtEnd(page: Page, width: number): Promise<void> {
  await page.setViewportSize({ width, height: VIEWPORT_HEIGHT });
  await freezeMotion(page);
  await gotoSettled(page, '/');
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await settleFrames(page);
}

test.describe('the home page ends one section step above the dock', {
  tag: '@cross-browser',
}, () => {
  for (const width of DOCK_WIDTHS) {
    test(`at ${width}px the footer's last line is at most one section step above the dock`, async ({
      page,
    }) => {
      await openAtEnd(page, width);
      const rhythm = await tokenPx(page, '--space-section');
      const copyright = await boxOf(page.locator('.footer-copyright'), 'the footer copyright line');
      const dock = await boxOf(page.locator('.dock'), 'the dock');
      const gap = dock.y - (copyright.y + copyright.height);
      expect(gap, 'the last line must clear the dock').toBeGreaterThan(0);
      expect(
        gap,
        `the page must end one section step (${rhythm}px) above the dock, with no extra band`,
      ).toBeLessThanOrEqual(rhythm + ROUNDING_PX);
    });
  }

  test('at 1280px the dock is gone and the footer keeps its own room below the last line', async ({
    page,
  }) => {
    await openAtEnd(page, WIDTH.DESKTOP);
    const room = await tokenPx(page, '--spacing-16');
    const copyright = await boxOf(page.locator('.footer-copyright'), 'the footer copyright line');
    const below = await page.evaluate(
      (bottom) => document.documentElement.scrollHeight - window.scrollY - bottom,
      copyright.y + copyright.height,
    );
    expect(below).toBeGreaterThanOrEqual(room - ROUNDING_PX);
    expect(below).toBeLessThanOrEqual(room + ROUNDING_PX);
  });
});

test.describe('the back-to-top button floats clear of the right edge and the dock', {
  tag: '@cross-browser',
}, () => {
  for (const width of PHONE_WIDTHS) {
    test(`at ${width}px the button keeps the inset token from the right edge and the dock`, async ({
      page,
    }) => {
      await openAtEnd(page, width);
      await revealToTop(page);
      const inset = await tokenPx(page, '--to-top-inset');
      const button = await boxOf(page.locator('.to-top-btn'), 'the back-to-top button');
      const dock = await boxOf(page.locator('.dock'), 'the dock');
      const viewportWidth = await page.evaluate(() => document.documentElement.clientWidth);
      expect(inset, 'the inset is a real spacing, not zero').toBeGreaterThan(0);
      expect(viewportWidth - (button.x + button.width)).toBeGreaterThanOrEqual(inset - ROUNDING_PX);
      expect(dock.y - (button.y + button.height)).toBeGreaterThanOrEqual(inset - ROUNDING_PX);
    });
  }

  for (const width of NO_BUTTON_WIDTHS) {
    test(`at ${width}px the page has no floating button to offset`, async ({ page }) => {
      await openAtEnd(page, width);
      await expect(page.locator('.to-top-btn')).toBeHidden();
    });
  }
});

test.describe('the footer keeps its log readable beside the floating button', {
  tag: '@cross-browser',
}, () => {
  for (const width of PHONE_WIDTHS) {
    test(`at ${width}px no log line ends on a lone token of ${ORPHAN_MAX_CHARS} characters or fewer`, async ({
      page,
    }) => {
      await openAtEnd(page, width);
      expect(
        await lastLineOrphansIn(page, '.footer-dmesg li', ORPHAN_MAX_CHARS),
        'a short last token stays with the word before it',
      ).toEqual([]);
    });

    test(`at ${width}px the copyright line ends one spacing step before the button`, async ({
      page,
    }) => {
      await openAtEnd(page, width);
      await revealToTop(page);
      const gap = await tokenPx(page, '--spacing-2');
      const button = await boxOf(page.locator('.to-top-btn'), 'the back-to-top button');
      const textRight = await page.evaluate(() => {
        const line = document.querySelector('.footer-copyright') as HTMLElement;
        const range = document.createRange();
        range.selectNodeContents(line);
        return Math.max(...[...range.getClientRects()].map((rect) => rect.right));
      });
      expect(textRight).toBeLessThanOrEqual(button.x - gap + ROUNDING_PX);
    });
  }
});
