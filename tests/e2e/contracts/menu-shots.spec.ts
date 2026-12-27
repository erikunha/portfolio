import { SECTION_REGISTRY } from '@/content/section-registry';
import {
  SECTION_HEIGHTS,
  SHOT_KINDS,
  SHOT_SIZES,
  SHOT_VIEWPORT,
  shotAsset,
} from '@/content/section-shot';
import { SITE_LOCALES } from '@/content/site-locale';
import { captureShots } from '@/scripts/menu-shots/capture';
import { expect, test } from '../_helpers/test';

const CAPTURE_TIMEOUT_MS = 180_000;
const HEIGHT_TOLERANCE = 0.25;
const PIXEL_RATIO = { desktop: 1, phone: 2 };

test('every section has a picture of the right size in both languages and sizes', async ({
  browser,
  baseURL,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium', 'the capture runs in Chromium only');
  test.setTimeout(CAPTURE_TIMEOUT_MS);

  const { shots, heights } = await captureShots(browser, baseURL ?? '');

  const expected = SITE_LOCALES.flatMap((locale) =>
    SHOT_SIZES.flatMap((size) =>
      SHOT_KINDS.flatMap((kind) =>
        SECTION_REGISTRY.map(({ id }) => shotAsset(locale, size, kind, id)),
      ),
    ),
  );
  expect(shots.map(({ asset }) => asset).sort()).toEqual(expected.sort());
  for (const size of SHOT_SIZES) {
    for (const { asset, width, height } of shots) {
      if (!asset.includes(`-${size}-window-`)) continue;
      expect(width, asset).toBe(SHOT_VIEWPORT[size].width * PIXEL_RATIO[size]);
      expect(height, asset).toBe(SHOT_VIEWPORT[size].height * PIXEL_RATIO[size]);
    }
    for (const { id } of SECTION_REGISTRY) {
      const measured = heights[size][id] ?? 0;
      const drawn = SECTION_HEIGHTS[size][id] ?? 0;
      expect(Math.abs(drawn - measured) / measured, `${size} ${id}`).toBeLessThan(HEIGHT_TOLERANCE);
    }
  }
});
