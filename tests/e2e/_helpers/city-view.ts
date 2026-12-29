import type { ElementHandle } from '@playwright/test';
import { githubCityCanvas } from '@/content/github-city-canvas';
import { SITE_LOCALE } from '@/content/site-locale';
import { VIEWPORTS, visibleGreenPixels } from '@/tests/e2e/_helpers/geometry';
import { waitForHydration } from '@/tests/e2e/_helpers/hydration';
import { freezeMotion } from '@/tests/e2e/_helpers/motion';
import { waitForSameReading } from '@/tests/e2e/_helpers/observe-window';
import { scrollToCenter } from '@/tests/e2e/_helpers/scroll';
import { expect, type Locator, type Page } from '@/tests/e2e/_helpers/test';

export const STAGE = '#sec-github .github-city-stage';
export const DRAW_TIMEOUT_MS = 15_000;
const LIT_GREEN = 60;
const FADED_EDGE_SHARE = 0.08;
const LEAST_LIT_PIXELS = 200;
const CANVAS_ALONE = `body * { visibility: hidden !important; transition: none !important }
  #sec-github .city-canvas-surface, #sec-github .city-canvas canvas { visibility: visible !important }
  #sec-github .city-canvas-step:focus { visibility: visible !important; opacity: 0 !important }`;
export const COUNTING = '#sec-github [data-tally]';
export const TIPS = '#sec-github .city-tips';
export const WORDS = githubCityCanvas[SITE_LOCALE.en];
const PIXEL_CHANGE = 40;
const SHOWN_OVER_THE_PICTURE =
  '.city-canvas-surface, .city-nav button:not([hidden], .city-back), .city-tag:not([data-off])';
const MOVED_SHARE = 0.01;
const SAME_SHARE = 0.001;
const SETTLE_GAP_MS = 300;
const TAG_DRIFT_PX = 2;
export const screenOf = (isMobile: boolean) => (isMobile ? VIEWPORTS.PHONE : VIEWPORTS.DESKTOP);

export async function open(
  page: Page,
  size: { width: number; height: number } = VIEWPORTS.DESKTOP,
): Promise<Locator> {
  await page.setViewportSize(size);
  await page.goto('/');
  await waitForHydration(page, STAGE);
  const stage = page.locator(STAGE);
  await scrollToCenter(stage);
  return stage;
}

async function litPixels(page: Page, picture: Buffer): Promise<number> {
  return page.evaluate(
    async ([encoded, green]) => {
      const bytes = Uint8Array.from(atob(encoded), (letter) => letter.charCodeAt(0));
      const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      const sheet = new OffscreenCanvas(image.width, image.height).getContext('2d');
      if (!sheet) return 0;
      sheet.drawImage(image, 0, 0);
      const { data } = sheet.getImageData(0, 0, image.width, image.height);
      let lit = 0;
      for (let index = 1; index < data.length; index += 4) if ((data[index] ?? 0) > green) lit++;
      return lit;
    },
    [picture.toString('base64'), LIT_GREEN] as const,
  );
}

type FrameCheck = { least?: number; replacing?: ElementHandle | undefined };

export async function waitForCityFrame(
  page: Page,
  { least = LEAST_LIT_PIXELS, replacing }: FrameCheck = {},
): Promise<void> {
  const count = () =>
    visibleGreenPixels(page, `${STAGE} canvas`, LIT_GREEN, FADED_EDGE_SHARE, replacing);
  await expect.poll(count, { timeout: DRAW_TIMEOUT_MS }).toBeGreaterThan(least);
}

export async function waitForPicture(page: Page, stage: Locator): Promise<void> {
  const canvas = stage.locator('canvas');
  await expect(canvas).toBeAttached({ timeout: DRAW_TIMEOUT_MS });
  await expect
    .poll(
      async () => {
        const picture = await canvas.screenshot({ style: CANVAS_ALONE });
        await scrollToCenter(stage);
        return litPixels(page, picture);
      },
      { timeout: DRAW_TIMEOUT_MS },
    )
    .toBeGreaterThan(LEAST_LIT_PIXELS);
}

export const step = (page: Page) => page.getByRole('slider', { name: WORDS.step });

export const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

async function viewOf(stage: Locator): Promise<string> {
  const shot = await stage.locator('canvas').screenshot({ style: CANVAS_ALONE });
  await expect
    .poll(
      () =>
        stage.evaluate(
          (node, shown) =>
            [...node.querySelectorAll(shown)].filter(
              (one) => getComputedStyle(one).visibility === 'hidden',
            ).length,
          SHOWN_OVER_THE_PICTURE,
        ),
      { timeout: DRAW_TIMEOUT_MS },
    )
    .toBe(0);
  return shot.toString('base64');
}

function changedShare(page: Page, before: string, after: string): Promise<number> {
  return page.evaluate(
    async ([first, second, least]) => {
      const read = async (encoded: string) => {
        const bytes = Uint8Array.from(atob(encoded), (letter) => letter.charCodeAt(0));
        const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
        const sheet = new OffscreenCanvas(image.width, image.height).getContext('2d');
        sheet?.drawImage(image, 0, 0);
        return sheet?.getImageData(0, 0, image.width, image.height).data ?? new Uint8ClampedArray();
      };
      const [one, other] = [await read(first), await read(second)];
      if (one.length !== other.length || one.length === 0) return 1;
      let changed = 0;
      for (let index = 1; index < one.length; index += 4) {
        if (Math.abs((one[index] ?? 0) - (other[index] ?? 0)) > least) changed++;
      }
      return changed / (one.length / 4);
    },
    [before, after, PIXEL_CHANGE] as const,
  );
}

export async function settledView(stage: Locator): Promise<string> {
  let latest = '';
  await waitForSameReading(
    async () => {
      latest = await viewOf(stage);
      return latest;
    },
    SETTLE_GAP_MS,
    DRAW_TIMEOUT_MS,
  );
  return latest;
}

export async function expectMovedFrom(page: Page, stage: Locator, before: string): Promise<void> {
  await expect
    .poll(async () => changedShare(page, before, await viewOf(stage)), {
      timeout: DRAW_TIMEOUT_MS,
    })
    .toBeGreaterThan(MOVED_SHARE);
}

export const repoPlaces = (stage: Locator) =>
  stage.locator('.city-tag-repo.city-tag-first:visible').evaluateAll(
    (tags, selector) =>
      tags.map((tag) => {
        if (!tag.checkVisibility({ opacityProperty: true, visibilityProperty: true })) {
          throw new Error('The repository name is invisible');
        }
        const origin = tag.closest(selector)?.getBoundingClientRect();
        if (!origin) throw new Error('The repository name has no city stage');
        const box = tag.getBoundingClientRect();
        return {
          name: tag.getAttribute('aria-label') ?? '',
          left: box.left - origin.left,
          top: box.top - origin.top,
        };
      }),
    STAGE,
  );

export async function expectViewBack(page: Page, stage: Locator, opening: string): Promise<void> {
  const returned = await settledView(stage);
  expect(await changedShare(page, opening, returned)).toBeLessThan(SAME_SHARE);
}

export async function expectBackAt(
  stage: Locator,
  opening: Awaited<ReturnType<typeof repoPlaces>>,
): Promise<void> {
  expect(opening.length).toBeGreaterThan(0);
  await expect
    .poll(async () => {
      const now = await repoPlaces(stage);
      return opening.filter((was) => {
        const is = now.find((one) => one.name === was.name);
        return !is || Math.hypot(is.left - was.left, is.top - was.top) > TAG_DRIFT_PX;
      });
    })
    .toEqual([]);
}

export async function dismissTips(page: Page): Promise<void> {
  await expect(page.locator(TIPS)).toBeVisible({ timeout: DRAW_TIMEOUT_MS });
  await page.keyboard.press('Escape');
  await expect(page.locator(TIPS)).toBeHidden();
}

export async function openStill(
  page: Page,
  size: { width: number; height: number },
): Promise<Locator> {
  await freezeMotion(page);
  const stage = await open(page, size);
  await waitForPicture(page, stage);
  await expect(page.locator(COUNTING)).toHaveCount(0, { timeout: DRAW_TIMEOUT_MS });
  await dismissTips(page);
  return stage;
}

export const freePoint = (page: Page) =>
  page.locator(`${STAGE} canvas`).evaluate((canvas) => {
    const box = canvas.getBoundingClientRect();
    for (const down of [0.5, 0.45, 0.55, 0.4, 0.6]) {
      for (const across of [0.5, 0.4, 0.6, 0.3, 0.7]) {
        const x = box.left + box.width * across;
        const y = box.top + box.height * down;
        if (document.elementFromPoint(x, y) === canvas) return { x, y };
      }
    }
    throw new Error('the picture has no free point');
  });

export async function skyline(page: Page, stage: Locator) {
  const picture = await settledView(stage);
  return page.evaluate(
    async ([encoded, green]) => {
      const bytes = Uint8Array.from(atob(encoded), (letter) => letter.charCodeAt(0));
      const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      const { width, height } = image;
      const sheet = new OffscreenCanvas(width, height).getContext('2d');
      if (!sheet) throw new Error('Cannot read the city picture');
      sheet.drawImage(image, 0, 0);
      const { data } = sheet.getImageData(0, 0, width, height);
      let left = width;
      let right = 0;
      let sum = 0;
      let count = 0;
      for (let index = 1; index < data.length; index += 4) {
        if ((data[index] ?? 0) <= green) continue;
        const x = Math.floor(index / 4) % width;
        left = Math.min(left, x);
        right = Math.max(right, x);
        sum += x;
        count++;
      }
      if (!count) throw new Error('The city has no lit pixels');
      return { centre: sum / count, span: right - left };
    },
    [picture, LIT_GREEN] as const,
  );
}
