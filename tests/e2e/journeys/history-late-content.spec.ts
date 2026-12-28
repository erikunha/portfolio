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
const STEP_MS = 100;
const STILL_FRAMES = 30;
const TOLERANCE_PX = 2;
const READER_MOVES_PX = 300;

type Held = { waiting: boolean };

async function revealAfterLoad(page: Page, readerMovesPx: number): Promise<void> {
  await page.addInitScript(
    ([reveal, stepMs, movesPx, waitingShell]) => {
      const later = window.setTimeout.bind(window);
      const frame = window.requestAnimationFrame.bind(window);
      const held: (() => void)[] = [];
      let released = false;
      const hold = (show: () => void) => {
        if (released) show();
        else held.push(show);
        return 0;
      };
      window.requestAnimationFrame = (callback) =>
        callback.name === reveal ? hold(() => callback(performance.now())) : frame(callback);
      window.setTimeout = ((callback: () => void, ...rest: [number?]) =>
        callback.name === reveal
          ? hold(callback)
          : later(callback, ...rest)) as typeof window.setTimeout;
      const release = () => {
        const waiting = document.querySelector(waitingShell) !== null;
        Object.assign(window, { heldContent: { waiting } });
        released = true;
        for (const show of held) show();
      };
      const moveThenRelease = () => {
        if (movesPx) window.scrollBy({ top: movesPx, behavior: 'instant' });
        later(release, stepMs);
      };
      const onceThePlaceIsRestored = () => later(moveThenRelease, stepMs);
      window.addEventListener('load', () => later(onceThePlaceIsRestored));
    },
    [REVEAL, STEP_MS, readerMovesPx, WAITING_SHELL] as const,
  );
}

async function heldContent(page: Page): Promise<Held> {
  const held = await page.waitForFunction(
    () => (window as unknown as { heldContent?: Held }).heldContent,
  );
  await expect(page.locator(WAITING_SHELL)).toHaveCount(0);
  await settleFrames(page, STILL_FRAMES);
  return (await held.jsonValue()) as Held;
}

const topOf = (page: Page) =>
  page.locator(`#${LEFT_AT}`).evaluate((section) => section.getBoundingClientRect().top);

async function leaveAndReturn(page: Page, readerMovesPx: number): Promise<number> {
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

  await revealAfterLoad(page, readerMovesPx);
  await page.goBack();
  await page.goForward();
  return left;
}

test('content that arrives after Forward does not move the reader', {
  tag: '@cross-browser',
}, async ({ page }) => {
  const left = await leaveAndReturn(page, 0);

  const held = await heldContent(page);

  expect(held.waiting).toBe(true);
  expect(Math.abs((await topOf(page)) - left)).toBeLessThanOrEqual(TOLERANCE_PX);
});

test('content that arrives after Forward leaves a reader who moved alone', {
  tag: '@cross-browser',
}, async ({ page }) => {
  const left = await leaveAndReturn(page, READER_MOVES_PX);

  const held = await heldContent(page);

  expect(held.waiting).toBe(true);
  const moved = left - (await topOf(page));
  expect(Math.abs(moved - READER_MOVES_PX)).toBeLessThan(READER_MOVES_PX / 2);
});
