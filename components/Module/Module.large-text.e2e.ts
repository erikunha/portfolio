import { WIDTH } from '@/tests/e2e/_helpers/geometry';
import { scrollToCenter } from '@/tests/e2e/_helpers/scroll';
import { gotoSettled } from '@/tests/e2e/_helpers/streamed';
import { expect, test } from '@/tests/e2e/_helpers/test';
import { fitFaults } from '@/tests/e2e/_helpers/text-fit';

const VIEWPORT_HEIGHT = 900;
const WIDTHS = [WIDTH.PHONE_NARROW, WIDTH.PHONE_COMPACT, WIDTH.PHONE, WIDTH.PHONE_ANDROID_LARGE];
const HEADINGS = 'main section[id] > header';

test.describe('every section heading with the text at 200% @cross-browser', () => {
  test.use({ hasTouch: true, isMobile: true });

  for (const path of ['/', '/pt']) {
    for (const width of WIDTHS) {
      test(`${path} shows the whole name and command of each section at ${width}`, async ({
        page,
      }) => {
        await page.setViewportSize({ width, height: VIEWPORT_HEIGHT });
        await gotoSettled(page, path);
        await page.evaluate(() => {
          document.documentElement.style.fontSize = '200%';
        });
        const headers = page.locator(HEADINGS);
        const count = await headers.count();
        expect(count, 'the section headings were not found').toBeGreaterThan(1);

        const faults: string[] = [];
        for (let index = 0; index < count; index += 1) {
          const header = headers.nth(index);
          await scrollToCenter(header);
          const found = await fitFaults(header, { frames: 'header', controls: 'svg' });
          const id = await header.evaluate((node) => node.parentElement?.id);
          expect(found.measured, `${id}: the heading was not measured`).toBeGreaterThan(0);
          faults.push(
            ...found.outside.map((word) => `${id}: ${word} leaves the card`),
            ...found.split.map((word) => `${id}: ${word} fits on a line but runs over two`),
          );
        }
        expect(faults).toEqual([]);
      });
    }

    test(`${path} keeps the lines below a wrapped command still while it types`, async ({
      page,
    }) => {
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await page.setViewportSize({ width: WIDTH.PHONE_NARROW, height: VIEWPORT_HEIGHT });
      await gotoSettled(page, path);
      await page.evaluate(() => {
        document.documentElement.style.fontSize = '200%';
      });
      const sections = page.locator('main section[id]:has(> header)');
      const count = await sections.count();
      expect(count, 'the section headings were not found').toBeGreaterThan(1);

      for (let index = 0; index < count; index += 1) {
        const section = sections.nth(index);
        await scrollToCenter(section);
        const measure = () =>
          section.evaluate((node) => {
            const header = node.querySelector(':scope > header');
            const body = header?.nextElementSibling;
            return Math.round(
              (body?.getBoundingClientRect().top ?? 0) - node.getBoundingClientRect().top,
            );
          });
        await section.evaluate((node) => {
          scrollBy(0, node.getBoundingClientRect().top - innerHeight + 1);
        });
        const entering = await measure();
        await section.evaluate((node) => node.scrollIntoView({ block: 'start' }));
        expect(await measure()).toBe(entering);
      }
    });
  }
});
