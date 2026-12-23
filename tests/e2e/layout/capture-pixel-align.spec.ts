import { withWholePixelTop } from '../_helpers/pixel-align';
import { expect, test } from '../_helpers/test';

const SECTION_ABOVE_HEIGHTS_PX = [120, 120.25, 120.5, 120.75] as const;

const SCROLL_PX = 40;
const WHOLE_PIXEL_DIGITS = 1;
const PAGE_PADDING = '10.4px';

const pageWithSectionAbove = (height: number) => `<!doctype html>
<body style="margin:0;padding-top:${PAGE_PADDING};background:#000;color:#0f0;font:14px/1.55 monospace">
<div style="height:${height}px"></div>
<section style="border:1px solid #0f0;padding:8.3px">
<p>knowing when a tool is a force multiplier</p><p>writing specs someone else can ship</p>
</section>
<div style="height:3000px"></div>
</body>`;

test.describe('a section captured for the cloud comparison', () => {
  test('gives the same image whatever fraction of a pixel the section above adds', async ({
    page,
  }) => {
    const plain: string[] = [];
    const aligned: string[] = [];
    for (const height of SECTION_ABOVE_HEIGHTS_PX) {
      await page.setContent(pageWithSectionAbove(height));
      await page.evaluate((top) => window.scrollTo(0, top), SCROLL_PX);
      const section = page.locator('section');
      const capture = async () => (await section.screenshot({ scale: 'css' })).toString('base64');
      plain.push(await capture());
      aligned.push(
        await withWholePixelTop(page, section, async () => {
          const top = await section.evaluate(
            (node) => node.getBoundingClientRect().top + window.scrollY,
          );
          expect(top, 'the section starts on a whole pixel').toBeCloseTo(
            Math.round(top),
            WHOLE_PIXEL_DIGITS,
          );
          return capture();
        }),
      );
      expect(
        await page.evaluate(() => document.body.style.paddingTop),
        'the page keeps its own padding after the capture',
      ).toBe(PAGE_PADDING);
    }

    expect(
      new Set(plain).size,
      'the fraction reaches the image when nothing aligns it, so this page can show the defect',
    ).toBeGreaterThan(1);
    expect(new Set(aligned).size, 'every aligned capture is the same image').toBe(1);
  });
});
