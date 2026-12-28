import { READING_PATHS } from '@/content/reading-paths';
import { SECTION_ID, sectionPath } from '@/content/section-registry';
import { localizedPath, SITE_LOCALE } from '@/content/site-locale';
import { settleFrames, VIEWPORTS } from '@/tests/e2e/_helpers/geometry';
import { freezeMotion } from '@/tests/e2e/_helpers/motion';
import { expect, type Page, test } from '@/tests/e2e/_helpers/test';

const ADDRESSED = SECTION_ID.projects;
const LEFT_AT = SECTION_ID.career;
const WAITING_SHELL = '[data-testid="shell-loading"]';
const REVEAL = 'bound $RV';
const HELD_AFTER_LOAD_MS = 1500;
const STILL_FRAMES = 30;
const TOLERANCE_PX = 2;
const READER_MOVES_PX = 300;

async function holdStreamedContent(page: Page): Promise<void> {
  await page.addInitScript(
    ([reveal, heldMs]) => {
      const later = window.setTimeout.bind(window);
      const afterLoad = (show: () => void) => {
        if (document.readyState === 'complete') later(show, heldMs);
        else window.addEventListener('load', () => later(show, heldMs));
        return 0;
      };
      const frame = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = (callback) =>
        callback.name === reveal ? afterLoad(() => callback(performance.now())) : frame(callback);
      window.setTimeout = ((callback: () => void, ...rest: [number?]) =>
        callback.name === reveal
          ? afterLoad(callback)
          : later(callback, ...rest)) as typeof window.setTimeout;
    },
    [REVEAL, HELD_AFTER_LOAD_MS] as const,
  );
}

const topOf = (page: Page) =>
  page.locator(`#${LEFT_AT}`).evaluate((section) => section.getBoundingClientRect().top);

async function leaveAndReturn(page: Page): Promise<number> {
  await freezeMotion(page);
  await page.setViewportSize(VIEWPORTS.DESKTOP);
  await page.goto(localizedPath(SITE_LOCALE.en, READING_PATHS.cv));
  await page.goto(sectionPath(SITE_LOCALE.en, ADDRESSED));
  await expect(page.locator(WAITING_SHELL)).toHaveCount(0);
  await page
    .locator(`#${LEFT_AT}`)
    .evaluate((section) => section.scrollIntoView({ behavior: 'instant' }));
  await settleFrames(page, STILL_FRAMES);
  const left = await topOf(page);

  await holdStreamedContent(page);
  await page.goBack();
  await page.goForward();
  await page.waitForLoadState('load');
  await expect(page.locator(WAITING_SHELL)).toHaveCount(1);
  return left;
}

test('content that arrives after Forward does not move the reader', {
  tag: '@cross-browser',
}, async ({ page }) => {
  const left = await leaveAndReturn(page);

  await expect(page.locator(WAITING_SHELL)).toHaveCount(0);
  await settleFrames(page, STILL_FRAMES);

  expect(Math.abs((await topOf(page)) - left)).toBeLessThanOrEqual(TOLERANCE_PX);
});

test('content that arrives after Forward leaves a reader who moved alone', {
  tag: '@cross-browser',
}, async ({ page }) => {
  await leaveAndReturn(page);
  await settleFrames(page);
  const moved = await page.evaluate((by) => {
    window.scrollBy({ top: by, behavior: 'instant' });
    return window.scrollY;
  }, READER_MOVES_PX);
  await expect(page.locator(WAITING_SHELL)).toHaveCount(1);

  await expect(page.locator(WAITING_SHELL)).toHaveCount(0);
  await settleFrames(page, STILL_FRAMES);

  const kept = await page.evaluate(() => window.scrollY);
  expect(Math.abs(kept - moved)).toBeLessThan(READER_MOVES_PX / 2);
});
