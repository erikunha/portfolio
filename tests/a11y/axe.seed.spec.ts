import AxeBuilder from '@axe-core/playwright';
import { AXE_PROFILE_TAGS } from '../e2e/_helpers/axe-profile';
import { expect, test } from '../e2e/_helpers/test';

const IMAGE_WITHOUT_ALT = `<!doctype html>
<html lang="en">
  <head><title>Seeded violation</title></head>
  <body><main><h1>Seeded violation</h1><img src="data:," width="10" height="10"></main></body>
</html>`;

test('the axe scan reports a seeded image without alt text', async ({ page }) => {
  await page.setContent(IMAGE_WITHOUT_ALT);
  const results = await new AxeBuilder({ page }).withTags(AXE_PROFILE_TAGS).analyze();

  expect(results.violations.map((violation) => violation.id)).toEqual(['image-alt']);
});
