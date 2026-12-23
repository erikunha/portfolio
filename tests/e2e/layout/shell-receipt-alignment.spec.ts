import { WIDTH } from '@/tests/e2e/_helpers/geometry';
import { freezeMotion } from '@/tests/e2e/_helpers/motion';
import { askShell, openShell, SHELL_SELECTOR } from '@/tests/e2e/_helpers/shell';
import { expect, type Page, test } from '@/tests/e2e/_helpers/test';

const WIDE_WIDTHS = [WIDTH.DESKTOP, 1440, 1920] as const;
const VIEWPORT_HEIGHT = 900;
const SUBPIXEL_PX = 1;
const REQUEST_ID = '3f1c9a2e-7b44-4d0a-9c1e-5a8d2b6f0e71';

async function answerOnce(page: Page): Promise<void> {
  await page.route('**/api/ask', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'text/plain; charset=utf-8',
      headers: { 'X-Request-Id': REQUEST_ID },
      body: 'Erik builds agent platforms.',
    }),
  );
}

async function firstLineCenterOf(page: Page, selector: string): Promise<number> {
  return page
    .locator(selector)
    .first()
    .evaluate((element) => {
      const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
      let text = walker.nextNode();
      while (text && text.textContent?.trim() === '') text = walker.nextNode();
      const range = document.createRange();
      range.selectNodeContents(text ?? element);
      const firstLine = range.getClientRects()[0] ?? element.getBoundingClientRect();
      return firstLine.top + firstLine.height / 2;
    });
}

test.use({ deviceScaleFactor: 1 });

for (const width of WIDE_WIDTHS) {
  test(`the receipt text lines up with the button labels at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: VIEWPORT_HEIGHT });
    await freezeMotion(page);
    await answerOnce(page);
    await openShell(page);
    await askShell(page, 'what does erik build?');
    const receipt = page.locator(SHELL_SELECTOR.receipt);
    await expect(receipt).toBeVisible();

    const label = `${SHELL_SELECTOR.receipt} [data-testid="shell-receipt-primary"] .shell-label-stack > span[data-current]`;
    const labelCenter = await firstLineCenterOf(page, label);
    for (const part of [
      '.shell-receipt-title',
      '.shell-receipt-id',
      '.shell-receipt-count',
      '.shell-receipt-retention',
    ]) {
      const partCenter = await firstLineCenterOf(page, `${SHELL_SELECTOR.receipt} ${part}`);
      expect(
        Math.abs(partCenter - labelCenter),
        `${part} sits on the same line as the copy id label`,
      ).toBeLessThanOrEqual(SUBPIXEL_PX);
    }
  });
}
