import type { Browser } from '@playwright/test';
import { SECTION_REGISTRY } from '@/content/section-registry';
import {
  SECTION_HEIGHTS,
  SHOT_KINDS,
  SHOT_OUTPUT_WIDTH,
  SHOT_SIZES,
  shotAsset,
} from '@/content/section-shot';
import { SITE_LOCALES } from '@/content/site-locale';
import { localizedPath } from '@/content/site-locale-core';
import { type Capture, captureShots } from '@/scripts/menu-shots/capture';
import { WIDTH } from '../_helpers/geometry';
import { openSectionMenu } from '../_helpers/hydration';
import { gotoSettled } from '../_helpers/streamed';
import { expect, test } from '../_helpers/test';

const CAPTURE_TIMEOUT_MS = 180_000;
const HEIGHT_TOLERANCE = 0.25;
const WINDOW_WIDTHS = [WIDTH.DESKTOP, WIDTH.DESKTOP_RETINA];
const WINDOW_HEIGHT = 913;
const PAN_END_MS = 9_499;
const SUBPIXEL_PX = 0.5;
const WINDOW_LIMIT_BYTES = 110 * 1024;
const RATIO_TOLERANCE = 0.01;
const PICTURE_PATH = /\/menu-shots\/(\w+)\/(\w+)\/(\w+)\/([\w-]+\.avif)/;

test.describe.configure({ mode: 'serial' });

let captured: Promise<Capture> | undefined;
const captureOnce = (browser: Browser, baseUrl: string) => {
  captured ??= captureShots(browser, baseUrl);
  return captured;
};

test('every section has a picture of the right size in both languages and sizes', async ({
  browser,
  baseURL,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium', 'the capture runs in Chromium only');
  test.setTimeout(CAPTURE_TIMEOUT_MS);

  const { shots, heights, frames } = await captureOnce(browser, baseURL ?? '');

  const expected = SITE_LOCALES.flatMap((locale) =>
    SHOT_SIZES.flatMap((size) =>
      SHOT_KINDS.flatMap((kind) =>
        SECTION_REGISTRY.map(({ id }) => shotAsset(locale, size, kind, id)),
      ),
    ),
  );
  expect(shots.map(({ asset }) => asset).sort()).toEqual(expected.sort());
  for (const size of SHOT_SIZES) {
    for (const locale of SITE_LOCALES) {
      const total = shots
        .filter(({ asset }) => asset.startsWith(`${locale}-${size}-window-`))
        .reduce((sum, { bytes }) => sum + bytes.length, 0);
      console.log(`menu window pictures ${locale} ${size}: ${total} B`);
    }
    for (const { asset, width, height } of shots) {
      if (!asset.includes(`-${size}-window-`)) continue;
      const weight = shots.find((shot) => shot.asset === asset)?.bytes.length ?? 0;
      expect.soft(weight, asset).toBeLessThanOrEqual(WINDOW_LIMIT_BYTES);
      const frame = frames[asset];
      if (!frame) throw new Error(`no frame for ${asset}`);
      const { clip, section, content } = frame;
      expect(width, asset).toBe(SHOT_OUTPUT_WIDTH[size]);
      expect(Math.abs(height - (width * clip.height) / clip.width), asset).toBeLessThan(2);
      expect(clip.x, asset).toBeLessThanOrEqual(section.x);
      expect(clip.x + clip.width, asset).toBeGreaterThanOrEqual(section.x + content);
      expect(clip.y, asset).toBeLessThanOrEqual(section.y);
    }
    for (const { id } of SECTION_REGISTRY) {
      const measured = heights[size][id] ?? 0;
      const drawn = SECTION_HEIGHTS[size][id] ?? 0;
      expect(Math.abs(drawn - measured) / measured, `${size} ${id}`).toBeLessThan(HEIGHT_TOLERANCE);
    }
  }
});

for (const locale of SITE_LOCALES) {
  for (const width of WINDOW_WIDTHS) {
    test(`the window shows each ${locale} section whole across at ${width} wide`, async ({
      page,
      browser,
      baseURL,
    }, testInfo) => {
      test.skip(testInfo.project.name !== 'chromium', 'the capture runs in Chromium only');
      test.setTimeout(CAPTURE_TIMEOUT_MS);
      const { shots, frames } = await captureOnce(browser, baseURL ?? '');
      const bytes = new Map(shots.map((shot) => [shot.asset, shot.bytes]));
      await page.route('**/menu-shots/**', (route) => {
        const [, lang, size, kind, file] = PICTURE_PATH.exec(route.request().url()) ?? [];
        return route.fulfill({
          contentType: 'image/avif',
          body: bytes.get(`${lang}-${size}-${kind}-${file}`) ?? Buffer.alloc(0),
        });
      });
      await page.setViewportSize({ width, height: WINDOW_HEIGHT });
      await gotoSettled(page, localizedPath(locale, '/'));
      await openSectionMenu(page);

      let panned = 0;
      for (const { id } of SECTION_REGISTRY) {
        await page.locator(`#section-drawer .wm-item[data-sec="${id}"]`).hover();
        const shot = page.locator(`#section-drawer .wm-shot[data-sec="${id}"]`);
        await expect(shot).toHaveAttribute('data-on', '');
        await shot.locator('img').evaluate((image: HTMLImageElement) => image.decode());
        const seen = await shot.evaluate((node, end) => {
          const screen = node.querySelector('.wm-screen') as HTMLElement;
          const image = screen.querySelector('img') as HTMLImageElement;
          const at = (time: number) => {
            for (const animation of image.getAnimations()) {
              animation.pause();
              animation.currentTime = time;
            }
            return image.getBoundingClientRect().toJSON() as DOMRect;
          };
          return {
            fit: getComputedStyle(image).objectFit,
            natural: image.naturalWidth / image.naturalHeight,
            start: at(0),
            end: at(end),
            screen: screen.getBoundingClientRect().toJSON() as DOMRect,
            fade: Number.parseFloat(getComputedStyle(screen, '::before').height) > 0,
          };
        }, PAN_END_MS);
        const caption = await page
          .locator(`#section-drawer .wm-line span[data-sec="${id}"]`)
          .evaluate((line) => line.getClientRects().length);
        const { long } = frames[shotAsset(locale, 'desktop', 'window', id)] ?? {};

        expect.soft(caption, `${id} caption lines`).toBe(1);
        expect.soft(seen.fade, `${id} fade`).toBe(long);
        expect.soft(seen.fit, `${id} is never cropped`).toBe('contain');
        expect.soft(seen.start.left, id).toBeGreaterThanOrEqual(seen.screen.left - SUBPIXEL_PX);
        expect.soft(seen.start.right, id).toBeLessThanOrEqual(seen.screen.right + SUBPIXEL_PX);
        if (long && seen.start.height > seen.screen.height + 1) {
          expect
            .soft(Math.abs(seen.start.width / seen.start.height / seen.natural - 1), `${id} ratio`)
            .toBeLessThan(RATIO_TOLERANCE);
          expect.soft(Math.abs(seen.start.top - seen.screen.top), id).toBeLessThan(1);
          expect.soft(seen.end.top, `${id} pans`).toBeLessThan(seen.start.top);
          expect
            .soft(Math.abs(seen.end.bottom - seen.screen.bottom), `${id} pan end`)
            .toBeLessThan(1);
          panned += 1;
        } else {
          expect.soft(seen.start.top, id).toBeGreaterThanOrEqual(seen.screen.top - SUBPIXEL_PX);
          expect.soft(seen.start.bottom, id).toBeLessThanOrEqual(seen.screen.bottom + SUBPIXEL_PX);
          expect.soft(seen.end.top, `${id} stays`).toBe(seen.start.top);
        }
      }
      expect(panned).toBeGreaterThan(0);
    });
  }
}
