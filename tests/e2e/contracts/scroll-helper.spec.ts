import { scrollToCenter } from '@/tests/e2e/_helpers/scroll';
import { expect, test } from '@/tests/e2e/_helpers/test';

const HIDDEN_WAIT_MS = 500;
const BELOW_THE_FOLD = '<div style="height:200vh"></div>';

test.describe('scrollToCenter', { tag: '@cross-browser' }, () => {
  test('brings a shown target into the viewport', async ({ page }) => {
    await page.setContent(`${BELOW_THE_FOLD}<button type="button">shown</button>`);
    await scrollToCenter(page.getByRole('button'));
    await expect(page.getByRole('button')).toBeInViewport();
  });

  test('fails on a target that is not shown, naming it', async ({ page }) => {
    await page.setContent(`${BELOW_THE_FOLD}<p style="display:none">hidden</p>`);
    await expect(scrollToCenter(page.locator('p'), { timeoutMs: HIDDEN_WAIT_MS })).rejects.toThrow(
      "locator('p') must be shown before the page scrolls to it",
    );
  });
});
