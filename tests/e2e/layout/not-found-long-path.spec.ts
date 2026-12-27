import { VIEWPORTS } from '@/tests/e2e/_helpers/geometry';
import { gotoSettled } from '@/tests/e2e/_helpers/streamed';
import { expect, test } from '@/tests/e2e/_helpers/test';

const LONG_PATH_CHARS = 200;
const NARROW_PHONE = VIEWPORTS.PHONE_NARROW;
const ROUTES = [`/${'a'.repeat(LONG_PATH_CHARS)}`, `/pt/${'b'.repeat(LONG_PATH_CHARS)}`];

test.describe(`the 404 address line at ${NARROW_PHONE.width}px`, () => {
  test.use({ viewport: NARROW_PHONE });

  for (const route of ROUTES) {
    test(`wraps a ${LONG_PATH_CHARS}-character path inside its line on ${route.slice(0, 4)}`, async ({
      page,
    }) => {
      await gotoSettled(page, route);
      const line = page.locator('main .err-asked');
      await expect(line).toBeVisible();
      const size = await line.evaluate((node) => ({
        scroll: node.scrollWidth,
        client: node.clientWidth,
      }));
      expect(size.scroll, 'the requested path runs past the line').toBeLessThanOrEqual(size.client);
    });
  }
});
