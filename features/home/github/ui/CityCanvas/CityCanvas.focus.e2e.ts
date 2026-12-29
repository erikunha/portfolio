import {
  DRAW_TIMEOUT_MS,
  dismissTips,
  open,
  step,
  waitForPicture,
} from '@/tests/e2e/_helpers/city-view';
import { VIEWPORTS } from '@/tests/e2e/_helpers/geometry';
import { DOUBLE_TEXT, setTextSize } from '@/tests/e2e/_helpers/large-text';
import { expect, test } from '@/tests/e2e/_helpers/test';

const READ_MS = 1000;

test('pauses the city tour while the reader tabs through the model', async ({ page }) => {
  test.slow();
  const stage = await open(page, VIEWPORTS.ZOOM_200);
  await waitForPicture(page, stage);
  await expect(stage).toBeInViewport();
  await dismissTips(page);
  const card = stage.locator('.city-canvas-box');
  await expect(card).toBeVisible({ timeout: DRAW_TIMEOUT_MS });
  const surface = stage.getByRole('application');
  await surface.focus();
  await expect(surface).toBeFocused();
  await expect(card).toBeHidden();
  const tag = stage.locator('.city-tag-first:visible').first();
  await tag.focus();
  await expect(tag).toBeFocused();
  const moved = await tag.evaluate(async (el, duration) => {
    const start = el.getBoundingClientRect();
    await new Promise((resolve) => setTimeout(resolve, duration));
    const end = el.getBoundingClientRect();
    return Math.hypot(end.x - start.x, end.y - start.y);
  }, READ_MS);
  expect(moved).toBe(0);
  await tag.blur();
  await expect(card).toBeVisible({ timeout: DRAW_TIMEOUT_MS });
});

test('keeps the city heading and focused slider clear of controls at double text size', async ({
  page,
}) => {
  const stage = await open(page, VIEWPORTS.PHONE_NARROW);
  await waitForPicture(page, stage);
  await setTextSize(page, DOUBLE_TEXT);
  const controls = stage.locator('.city-nav');
  const left = await controls.evaluate((el) => el.getBoundingClientRect().left);
  const edge = await page
    .locator('#sec-github [data-city-head] :is(h3, [aria-hidden])')
    .evaluateAll((nodes) => Math.max(...nodes.map((node) => node.getBoundingClientRect().right)));
  expect.soft(edge).toBeLessThanOrEqual(left);
  await step(page).focus();
  const slider = await step(page).boundingBox();
  expect(slider?.x).toBeGreaterThanOrEqual(0);
  expect((slider?.x ?? 0) + (slider?.width ?? 0)).toBeLessThanOrEqual(left);
});
