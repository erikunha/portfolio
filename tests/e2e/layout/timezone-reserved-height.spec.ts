import { settleFrames, VIEWPORTS } from '@/tests/e2e/_helpers/geometry';
import { freezeMotion } from '@/tests/e2e/_helpers/motion';
import { expect, test } from '@/tests/e2e/_helpers/test';

const SUBPIXEL_PX = 1;
const FIXED_NOW = new Date('2026-11-02T15:00:00Z');
const TALLEST_WIDTHS = [
  325, 329, 349, 352, 366, 371, 403, 410, 489, 490, 639, 767, 899, 1023, 1027, 1038, 1043, 1280,
];
const LOCALES = [
  { name: 'en', path: '/', locale: 'en-US', timezoneId: 'Europe/Berlin' },
  { name: 'pt', path: '/pt', locale: 'pt-BR', timezoneId: 'America/Sao_Paulo' },
] as const;

for (const { name, path, locale, timezoneId } of LOCALES) {
  test.describe(`the height reserved for the timezone panel, ${name}`, () => {
    test.use({ locale, timezoneId });

    test('holds the live panel at the tallest width of each band', async ({ page }) => {
      await freezeMotion(page);
      await page.clock.setFixedTime(FIXED_NOW);
      await page.goto(path);
      await page.locator('.contact-timezone').scrollIntoViewIfNeeded();
      await expect(page.getByTestId('contact-timezone')).toBeVisible();

      const short: string[] = [];
      for (const width of TALLEST_WIDTHS) {
        await page.setViewportSize({ width, height: VIEWPORTS.DESKTOP.height });
        await settleFrames(page);
        const { reserved, live } = await page.locator('.ctz-host').evaluate((host) => {
          const minHeight = Number.parseFloat(getComputedStyle(host).minHeight);
          const last = host.lastElementChild ?? host;
          const content = last.getBoundingClientRect().bottom - host.getBoundingClientRect().top;
          return { reserved: minHeight, live: content };
        });
        if (live - reserved >= SUBPIXEL_PX) short.push(`${width}px: ${live} in ${reserved}`);
      }

      expect(short, 'widths where the live panel is taller than its reserve').toEqual([]);
    });
  });
}
