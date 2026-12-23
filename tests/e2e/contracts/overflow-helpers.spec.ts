import { horizontalOverflow, VIEWPORTS } from '@/tests/e2e/_helpers/geometry';
import { contentCutBySections } from '@/tests/e2e/_helpers/section-clip';
import { expect, test } from '@/tests/e2e/_helpers/test';

const ROOT_CLIP = '<style>html,body{margin:0;overflow-x:clip}</style>';

test.describe('the overflow helpers name an element that is too wide', () => {
  test.use({ viewport: VIEWPORTS.PHONE });

  test('horizontalOverflow sees past the clip on the root', async ({ page }) => {
    await page.setContent(`${ROOT_CLIP}<div id="wide" style="width:500px;height:10px"></div>`);

    const offenders = await horizontalOverflow(page);

    expect(offenders).toEqual([
      'the page scrolls 110px past its 390px width',
      expect.stringContaining('div#wide right=500'),
    ]);
  });

  test('horizontalOverflow accepts a page that fits', async ({ page }) => {
    await page.setContent(`${ROOT_CLIP}<div style="width:390px;height:10px"></div>`);

    expect(await horizontalOverflow(page)).toEqual([]);
  });

  for (const attribute of ['', ' aria-hidden="true"']) {
    test(`contentCutBySections names a cut line of text${attribute}`, async ({ page }) => {
      await page.setContent(
        `<main><section id="box" style="width:100px;overflow:clip"><p${attribute} style="white-space:nowrap">a line much wider than its section</p></section></main>`,
      );

      const { sections, cuts } = await contentCutBySections(page);

      expect(sections).toBe(1);
      expect(cuts).toHaveLength(1);
      expect(cuts[0]).toMatch(/^#box "a line much wider than its section" cut \d+px on the right$/);
    });
  }

  test('contentCutBySections leaves out a section the reader can scroll', async ({ page }) => {
    await page.setContent(
      '<main><section style="width:100px;overflow-x:auto"><p style="white-space:nowrap">a line much wider than its section</p></section></main>',
    );

    expect(await contentCutBySections(page)).toEqual({ sections: 0, cuts: [] });
  });
});
