import { READING_PATHS } from '@/content/reading-paths';
import { SECTION_ID, sectionPath } from '@/content/section-registry';
import { localizedPath, SITE_LOCALE } from '@/content/site-locale';
import { settleFrames, VIEWPORTS } from '@/tests/e2e/_helpers/geometry';
import { freezeMotion } from '@/tests/e2e/_helpers/motion';
import { expect, type Page, test } from '@/tests/e2e/_helpers/test';

const SIZES = [VIEWPORTS.PHONE, VIEWPORTS.DESKTOP] as const;
const STILL_FRAMES = 30;
const TOLERANCE_PX = 2;
const REST_TIMEOUT_MS = 20_000;
const IN_THE_HERO_Y = 400;

const ADDRESSED = SECTION_ID.projects;
const ELSEWHERE = SECTION_ID.career;

function topOf(page: Page, id: string): Promise<number> {
  return page.evaluate(
    (target) => Math.round(document.getElementById(target)?.getBoundingClientRect().top ?? NaN),
    id,
  );
}

async function restingTop(page: Page, id: string): Promise<number> {
  await page.waitForLoadState('load');
  let last = Number.NaN;
  await expect
    .poll(
      async () => {
        await settleFrames(page, STILL_FRAMES, 'restingTop');
        const top = await topOf(page, id);
        const still = top === last;
        last = top;
        return still;
      },
      { message: `#${id} comes to rest`, timeout: REST_TIMEOUT_MS },
    )
    .toBe(true);
  return last;
}

async function expectTop(page: Page, id: string, top: number): Promise<void> {
  await expect
    .poll(async () => Math.abs((await topOf(page, id)) - top), {
      message: `#${id} is back where the reader left it`,
      timeout: REST_TIMEOUT_MS,
    })
    .toBeLessThanOrEqual(TOLERANCE_PX);
  expect(
    Math.abs((await restingTop(page, id)) - top),
    `#${id} stays where the reader left it`,
  ).toBeLessThanOrEqual(TOLERANCE_PX);
}

async function scrollToSection(page: Page, id: string): Promise<number> {
  await page.locator(`#${id}`).evaluate((node) => node.scrollIntoView({ behavior: 'instant' }));
  return restingTop(page, id);
}

for (const locale of Object.values(SITE_LOCALE)) {
  for (const size of SIZES) {
    const cv = localizedPath(locale, READING_PATHS.cv);
    const home = localizedPath(locale, '/');
    const section = sectionPath(locale, ADDRESSED);

    test.describe(`history keeps the place, ${locale} at ${size.width}px`, {
      tag: '@cross-browser',
    }, () => {
      test.slow();
      test.beforeEach(async ({ page }) => {
        await freezeMotion(page);
        await page.setViewportSize(size);
      });

      async function arriveFromTheCv(page: Page): Promise<number> {
        await page.goto(cv);
        await page.goto(section);
        await expect(page.locator(`#${ADDRESSED}`)).toBeInViewport();
        return restingTop(page, ADDRESSED);
      }

      async function backThenForward(page: Page): Promise<void> {
        await page.goBack();
        await expect.poll(() => new URL(page.url()).pathname).toBe(cv);
        await page.goForward();
        await expect.poll(() => new URL(page.url()).hash).toBe(`#${ADDRESSED}`);
        await page.waitForLoadState('load');
      }

      test('Forward returns to the section', async ({ page }) => {
        const left = await arriveFromTheCv(page);

        await backThenForward(page);

        await expectTop(page, ADDRESSED, left);
      });

      test('Forward returns to where the reader scrolled, past the section', async ({ page }) => {
        await arriveFromTheCv(page);
        const left = await scrollToSection(page, ELSEWHERE);

        await backThenForward(page);

        await expectTop(page, ELSEWHERE, left);
      });

      test('a reload keeps the place', async ({ page }) => {
        await page.goto(home);
        const left = await scrollToSection(page, ELSEWHERE);

        await page.reload();

        await expectTop(page, ELSEWHERE, left);
      });

      test('Back from a section of the same page returns to the top', async ({ page }) => {
        await page.goto(home);
        await page.waitForLoadState('load');
        await page.evaluate((hash) => window.location.assign(hash), `#${ADDRESSED}`);
        await expect(page.locator(`#${ADDRESSED}`)).toBeInViewport();

        await page.goBack();

        await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
      });
    });
  }
}

for (const locale of Object.values(SITE_LOCALE)) {
  const home = localizedPath(locale, '/');
  const cv = localizedPath(locale, READING_PATHS.cv);

  test(`a phone reader inside the hero stays there, ${locale}`, {
    tag: '@cross-browser',
  }, async ({ page }) => {
    test.slow();
    await freezeMotion(page);
    await page.setViewportSize(VIEWPORTS.PHONE);
    await page.goto(home);
    await page.waitForLoadState('load');
    await page.evaluate((top) => window.scrollTo(0, top), IN_THE_HERO_Y);
    const scrolled = () => page.evaluate(() => Math.round(window.scrollY));

    await page.reload();
    await page.waitForLoadState('load');
    await expect.poll(scrolled, { timeout: REST_TIMEOUT_MS }).toBe(IN_THE_HERO_Y);

    await page.goto(cv);
    await page.waitForLoadState('load');
    await page.goBack();
    await expect.poll(() => new URL(page.url()).pathname).toBe(home);
    await page.waitForLoadState('load');
    await expect.poll(scrolled, { timeout: REST_TIMEOUT_MS }).toBe(IN_THE_HERO_Y);
  });
}
