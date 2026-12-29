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
import { menuSettled } from '../_helpers/menu-pictures';
import { sharpness } from '../_helpers/sharpness';
import { gotoSettled } from '../_helpers/streamed';
import { expect, test } from '../_helpers/test';

const CAPTURE_TIMEOUT_MS = 360_000;
const HEIGHT_TOLERANCE = 0.25;
const WINDOW_WIDTHS = [
  WIDTH.PHONE_NARROW,
  WIDTH.PHONE,
  WIDTH.TABLET,
  WIDTH.DESKTOP,
  WIDTH.LAPTOP_16_INCH,
];
const WINDOW_HEIGHT = 913;
const WHOLE_LIMIT = 1.12;
const FADE_PX = 56;
const PX_PER_SECOND = 45;
const MOVING_SHARE = 0.88;
const MS_PER_SECOND = 1000;
const SUBPIXEL_PX = 0.5;
const SHARP_DECIBELS = 38;
const WINDOW_LIMIT_BYTES = 290 * 1024;
const PICTURE_PATH = /\/menu-shots\/[\w-]+\/(\w+)\/(\w+)\/(\w+)\/([\w-]+\.img)/;

const SHORTEST_CUT_SHAPE = 3.5;
const CAPTURED_SECTIONS = ['bio', 'sec-readme', 'sec-git-log', 'sec-live-metrics'];
test('a published picture is as sharp as a capture at its final size', async ({
  browser,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'chromium', 'the capture runs in Chromium only');
  test.setTimeout(CAPTURE_TIMEOUT_MS);
  const { published, upscaled, lowest, poor } = await sharpness(browser);
  console.log(
    `sharpness dB published ${published} upscaled ${upscaled} lowest ${lowest} quality30 ${poor}`,
  );

  expect(published).toBeGreaterThan(SHARP_DECIBELS);
  expect(lowest).toBeGreaterThan(poor);
  expect(upscaled).toBeLessThan(SHARP_DECIBELS);
  expect(poor).toBeLessThan(SHARP_DECIBELS);
});

for (const locale of SITE_LOCALES) {
  test.describe(`menu pictures in ${locale}`, () => {
    test.describe.configure({ mode: 'serial' });

    let captured: Promise<Capture> | undefined;
    const captureOnce = (browser: Browser, baseUrl: string) => {
      captured ??= captureShots(browser, baseUrl, {
        locales: [locale],
        pause: () => Promise.resolve(),
        sections: CAPTURED_SECTIONS,
      });
      return captured;
    };

    test('each captured section has a picture of the right size at both sizes', async ({
      browser,
      baseURL,
    }, testInfo) => {
      test.skip(testInfo.project.name !== 'chromium', 'the capture runs in Chromium only');
      test.setTimeout(CAPTURE_TIMEOUT_MS);

      const { shots, heights, frames, leftOut } = await captureOnce(browser, baseURL ?? '');

      const expected = SHOT_SIZES.flatMap((size) =>
        SHOT_KINDS.flatMap((kind) =>
          CAPTURED_SECTIONS.map((id) => shotAsset(locale, size, kind, id)),
        ),
      );
      const missing = leftOut.flatMap((asset) => [asset, asset.replace('-window-', '-strip-')]);
      expect([...shots.map(({ asset }) => asset), ...missing].sort()).toEqual(expected.sort());
      for (const asset of leftOut) expect(asset).toContain('window-sec-live-metrics');
      for (const size of SHOT_SIZES) {
        const total = shots
          .filter(({ asset }) => asset.startsWith(`${locale}-${size}-window-`))
          .reduce((sum, { bytes }) => sum + bytes.length, 0);
        console.log(`menu window pictures ${locale} ${size}: ${total} B`);
        for (const { asset, width, height } of shots) {
          if (!asset.includes(`-${size}-window-`)) continue;
          const weight = shots.find((shot) => shot.asset === asset)?.bytes.length ?? 0;
          expect.soft(weight, asset).toBeLessThanOrEqual(WINDOW_LIMIT_BYTES);
          const frame = frames[asset];
          if (!frame) throw new Error(`no frame for ${asset}`);
          const { clip, section, content } = frame;
          expect(Math.abs(width - SHOT_OUTPUT_WIDTH[size]), asset).toBeLessThan(3);
          expect(Math.abs(height - (width * clip.height) / clip.width), asset).toBeLessThan(2);
          expect(clip.x, asset).toBeLessThanOrEqual(section.x);
          expect(clip.x + clip.width, asset).toBeGreaterThanOrEqual(section.x + content);
          expect(clip.y, asset).toBeLessThanOrEqual(section.y);
          if (clip.height < section.height) {
            expect(clip.height / clip.width, asset).toBeGreaterThan(SHORTEST_CUT_SHAPE);
          }
        }
        for (const { id } of SECTION_REGISTRY) {
          const measured = heights[size][id] ?? 0;
          const drawn = SECTION_HEIGHTS[size][id] ?? 0;
          expect(Math.abs(drawn - measured) / measured, `${locale} ${size} ${id}`).toBeLessThan(
            HEIGHT_TOLERANCE,
          );
        }
      }
    });

    for (const width of WINDOW_WIDTHS) {
      test(`the window shows each ${locale} section whole across at ${width} wide`, async ({
        page,
        browser,
        baseURL,
      }, testInfo) => {
        test.skip(testInfo.project.name !== 'chromium', 'the capture runs in Chromium only');
        test.setTimeout(CAPTURE_TIMEOUT_MS);
        const { shots, leftOut } = await captureOnce(browser, baseURL ?? '');
        const bytes = new Map(shots.map((shot) => [shot.asset, shot.bytes]));
        await page.route('**/menu-shots/**', (route) => {
          const [, lang, size, kind, file] = PICTURE_PATH.exec(route.request().url()) ?? [];
          return route.fulfill({
            contentType:
              bytes.get(`${lang}-${size}-${kind}-${file}`)?.[0] === 0x52
                ? 'image/webp'
                : 'image/avif',
            body: bytes.get(`${lang}-${size}-${kind}-${file}`) ?? Buffer.alloc(0),
          });
        });
        await page.setViewportSize({ width, height: WINDOW_HEIGHT });
        await gotoSettled(page, localizedPath(locale, '/'));
        await openSectionMenu(page);
        await menuSettled(page);

        let panned = 0;
        for (const id of CAPTURED_SECTIONS) {
          await page.locator(`#section-drawer .wm-item[data-sec="${id}"]`).focus();
          const shot = page.locator(`#section-drawer .wm-shot[data-sec="${id}"]`);
          await expect(shot).toHaveAttribute('data-on', '');
          const size = width < WIDTH.LAPTOP ? 'phone' : 'desktop';
          if (leftOut.includes(shotAsset(locale, size, 'window', id))) {
            await expect(shot.locator('.wm-wait')).toBeVisible();
            await expect(shot.locator('img')).toBeHidden();
            continue;
          }
          await shot.locator('img').evaluate((image: HTMLImageElement) => image.decode());
          const seen = await shot.evaluate((node) => {
            const screen = node.querySelector('.wm-screen') as HTMLElement;
            const image = screen.querySelector('img') as HTMLImageElement;
            const [slide] = image.getAnimations();
            const duration = Number(slide?.effect?.getTiming().duration ?? 0);
            const at = (time: number) => {
              slide?.pause();
              if (slide) slide.currentTime = time;
              return image.getBoundingClientRect().toJSON() as DOMRect;
            };
            return {
              fit: getComputedStyle(image).objectFit,
              natural: image.naturalWidth / image.naturalHeight,
              duration,
              start: at(0),
              end: at(duration - 1),
              screen: screen.getBoundingClientRect().toJSON() as DOMRect,
              view: (screen.closest('.wm-view') as HTMLElement)
                .getBoundingClientRect()
                .toJSON() as DOMRect,
              fade: Number.parseFloat(getComputedStyle(screen, '::before').height) || 0,
              running: node.parentElement?.getAnimations({ subtree: true }).filter((running) => {
                const target = (running.effect as KeyframeEffect).target;
                return target instanceof HTMLImageElement && target !== image;
              }).length,
            };
          });
          const caption = await page
            .locator(`#section-drawer .wm-line span[data-sec="${id}"]`)
            .evaluate((line) => line.getClientRects().length);
          const scaled = seen.screen.width / seen.natural;
          const long = scaled > seen.screen.height * WHOLE_LIMIT;

          if (width >= WIDTH.DESKTOP) expect.soft(caption, `${id} caption lines`).toBe(1);
          expect.soft(seen.running, `${id} hidden pictures`).toBe(0);
          expect.soft(seen.screen.height, `${id} screen`).toBeGreaterThan(0);
          expect
            .soft(seen.screen.bottom, `${id} screen is not clipped`)
            .toBeLessThanOrEqual(seen.view.bottom + SUBPIXEL_PX);
          expect.soft(seen.screen.top, id).toBeGreaterThanOrEqual(seen.view.top - SUBPIXEL_PX);
          expect.soft(seen.screen.left, id).toBeGreaterThanOrEqual(seen.view.left - SUBPIXEL_PX);
          expect.soft(seen.screen.right, id).toBeLessThanOrEqual(seen.view.right + SUBPIXEL_PX);
          expect.soft(seen.fit, `${id} is never cropped`).toBe('contain');
          expect.soft(seen.fade, `${id} fade`).toBe(long ? FADE_PX : 0);
          expect.soft(seen.start.left, id).toBeGreaterThanOrEqual(seen.screen.left - SUBPIXEL_PX);
          expect.soft(seen.start.right, id).toBeLessThanOrEqual(seen.screen.right + SUBPIXEL_PX);
          if (long) {
            const travel = scaled - seen.screen.height + FADE_PX;
            expect.soft(Math.abs(seen.start.width - seen.screen.width), id).toBeLessThan(1);
            expect.soft(Math.abs(seen.start.top - seen.screen.top), id).toBeLessThan(1);
            expect
              .soft(Math.abs(seen.screen.bottom - FADE_PX - seen.end.bottom), `${id} end`)
              .toBeLessThan(2);
            expect
              .soft(
                Math.abs((travel / (seen.duration * MOVING_SHARE)) * MS_PER_SECOND - PX_PER_SECOND),
                `${id} speed`,
              )
              .toBeLessThan(1);
            panned += 1;
          } else {
            expect.soft(seen.duration, `${id} stays`).toBe(0);
            expect.soft(seen.start.top, id).toBeGreaterThanOrEqual(seen.screen.top - SUBPIXEL_PX);
            expect
              .soft(seen.start.bottom, id)
              .toBeLessThanOrEqual(seen.screen.bottom + SUBPIXEL_PX);
          }
        }
        expect(panned).toBeGreaterThan(0);
      });
    }
  });
}
