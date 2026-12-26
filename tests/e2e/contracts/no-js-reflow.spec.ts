import { horizontalOverflow, VIEWPORTS } from '@/tests/e2e/_helpers/geometry';
import { PUBLIC_ROUTES } from '@/tests/e2e/_helpers/routes';
import { expect, test } from '@/tests/e2e/_helpers/test';

test.use({ javaScriptEnabled: false });

const NARROW_REFLOW_ROUTES = ['/pt', ...PUBLIC_ROUTES.reading, ...PUBLIC_ROUTES.links];

for (const route of NARROW_REFLOW_ROUTES) {
  test(`${route} does not scroll sideways at 320 with JavaScript off`, async ({ page }) => {
    await page.setViewportSize(VIEWPORTS.PHONE_NARROW);
    await page.goto(route);

    expect(await horizontalOverflow(page)).toEqual([]);
  });
}
